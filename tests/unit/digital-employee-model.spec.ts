import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildDelegateExpenseDraft,
  digitalEmployeeActions,
  formatDutyTrigger,
  getDigitalEmployeeState,
  readDigitalEmployeeDutyScope,
  readDigitalEmployeeTab,
  resetDigitalEmployeeCacheForTests,
  validatePersonalMemoryInput,
} from '../../apps/web/src/demos/agent-workspace/digital-employee-model';
import { draftTotal } from '../../apps/web/src/demos/agent-workspace/submission-model';
import { buildWorkspaceNotifications } from '../../apps/web/src/demos/agent-workspace/notification-center-model';

describe('digital-employee frontend model', () => {
  beforeEach(() => {
    resetDigitalEmployeeCacheForTests();
    digitalEmployeeActions.simulateEvent('reset');
  });

  it('redirects legacy #schedules route into duties tab with scheduled scope', () => {
    expect(readDigitalEmployeeTab('#schedules')).toBe('duties');
    expect(readDigitalEmployeeDutyScope('#schedules')).toBe('scheduled');
    expect(readDigitalEmployeeTab('#digital-employee')).toBe('overview');
    expect(readDigitalEmployeeDutyScope('#digital-employee')).toBe('all');
    expect(readDigitalEmployeeTab('#digital-employee?tab=memory')).toBe(
      'memory',
    );
    expect(readDigitalEmployeeTab('#digital-employee?tab=grants')).toBe(
      'grants',
    );
    expect(readDigitalEmployeeTab('#digital-employee?tab=unknown')).toBe(
      'overview',
    );
  });

  it('builds accurate prefilled expense drafts for Wu Xia matching card totals', () => {
    const shanghai = buildDelegateExpenseDraft('expense-delegate-shanghai');
    expect(shanghai).not.toBeNull();
    expect(shanghai!.draft.applicant).toBe('吴侠');
    expect(shanghai!.draft.department).toBe('财务部');
    expect(shanghai!.draft.applicationId).toBe('TA-20261113-015');
    expect(shanghai!.draft.legs.length).toBe(2);
    expect(draftTotal(shanghai!.draft)).toBe(186400);

    const nanjing = buildDelegateExpenseDraft('expense-delegate-nanjing');
    expect(nanjing).not.toBeNull();
    expect(nanjing!.draft.applicant).toBe('吴侠');
    expect(draftTotal(nanjing!.draft)).toBe(142000);
  });

  it('formats structured duty triggers cleanly without free-text errors', () => {
    const hybrid = formatDutyTrigger({
      triggerType: 'hybrid',
      eventTriggers: ['trip_ended', 'claim_returned'],
      scheduleFrequency: 'weekdays',
      scheduleTime: '09:30',
    });
    expect(hybrid.triggerPrimary).toBe('差旅行程结束 / 单据退回待补料');
    expect(hybrid.triggerSecondary).toBe('工作日 09:30 复查');

    const weekly = formatDutyTrigger({
      triggerType: 'schedule',
      scheduleFrequency: 'weekly',
      scheduleTime: '18:00',
      scheduleWeekdays: [1, 5],
    });
    expect(weekly.triggerPrimary).toBe('每周一、五 18:00');
  });

  it('blocks compliance thresholds and sensitive credentials in personal memory', () => {
    const threshold = validatePersonalMemoryInput(
      '住宿超标提醒',
      '住宿超过 600 元时审核提醒并拦截提交',
    );
    expect(threshold.ok).toBe(false);
    if (!threshold.ok) {
      expect(threshold.code).toBe('RULE_THRESHOLD_REQUIRES_RULE');
      expect(threshold.destination).toBe('#rules');
    }

    const secret = validatePersonalMemoryInput(
      '常用报销账号',
      '银行卡号 6222021001123456789',
    );
    expect(secret.ok).toBe(false);
    if (!secret.ok) {
      expect(secret.code).toBe('SENSITIVE_SECRET_BLOCKED');
    }

    const valid = validatePersonalMemoryInput(
      '汇报偏好',
      '先给核心结论，再按部门列同比和环比变化',
    );
    expect(valid.ok).toBe(true);
  });

  it('revokes individual or all duty grants and respects global pause brake', () => {
    const initial = getDigitalEmployeeState();
    const duty = initial.duties.find((d) => d.id === 'duty-travel-reimburse')!;
    expect(duty.grantedActions).toContain('prepare_submission_draft');

    digitalEmployeeActions.revokeGrant(
      'duty-travel-reimburse',
      'prepare_submission_draft',
    );
    const afterRevoke = getDigitalEmployeeState().duties.find(
      (d) => d.id === 'duty-travel-reimburse',
    )!;
    expect(afterRevoke.grantedActions).not.toContain(
      'prepare_submission_draft',
    );

    digitalEmployeeActions.revokeAllDutyGrants('duty-hiklink-copilot');
    const cleared = getDigitalEmployeeState().duties.find(
      (d) => d.id === 'duty-hiklink-copilot',
    )!;
    expect(cleared.grantedActions).toEqual([]);

    digitalEmployeeActions.togglePaused();
    expect(getDigitalEmployeeState().profile.paused).toBe(true);
    digitalEmployeeActions.runDutyNow('duty-travel-reimburse');
    const latestRun = getDigitalEmployeeState().duties.find(
      (d) => d.id === 'duty-travel-reimburse',
    )!.runs[0];
    expect(latestRun.status).toBe('blocked_by_policy');
  });

  it('prevents sending restricted cross-department HIKLINK messages and supports Story 3 return flow', () => {
    digitalEmployeeActions.simulateEvent('hiklink_restricted');
    const blocked =
      digitalEmployeeActions.sendHiklinkReply('hl-sim-restricted');
    expect(blocked.ok).toBe(false);

    const allowed = digitalEmployeeActions.sendHiklinkReply('hl-rd-travel-11');
    expect(allowed.ok).toBe(true);
    expect(
      getDigitalEmployeeState().hiklinkMessages.find(
        (m) => m.id === 'hl-rd-travel-11',
      )?.replyStatus,
    ).toBe('sent_simulated');

    digitalEmployeeActions.sendCollabRequest(
      'collab-bx-001',
      '请补充客户拜访签收表',
    );
    expect(getDigitalEmployeeState().collaborations[0].status).toBe(
      'sent_waiting',
    );

    digitalEmployeeActions.simulateEvent('collab_returned');
    const collab = getDigitalEmployeeState().collaborations[0];
    expect(collab.status).toBe('returned_rereviewed');
    expect(collab.afterReview?.score).toBe(94);
    expect(collab.returnedAttachments.length).toBe(2);
  });

  it('aggregates pending digital employee proposals into Notification Center', () => {
    const state = getDigitalEmployeeState();
    const notices = buildWorkspaceNotifications({
      tasks: [],
      proposals: state.proposals,
    });
    expect(notices.length).toBe(3);
    expect(
      notices.every((n) => n.kind === 'delegate_confirm' && n.unread),
    ).toBe(true);
    expect(
      notices.some((n) => n.delegateTarget?.targetKind === 'submission'),
    ).toBe(true);
    expect(
      notices.some((n) => n.delegateTarget?.targetKind === 'hiklink'),
    ).toBe(true);
    expect(notices.some((n) => n.delegateTarget?.targetKind === 'collab')).toBe(
      true,
    );
  });
});
