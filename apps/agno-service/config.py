from pathlib import Path
import os
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(os.getenv('AGNO_ENV_FILE') or ROOT / '.env')
DATA_DIR = Path(os.getenv('AGNO_DATA_DIR', str(ROOT / '.runtime' / 'agno-local'))).resolve()
MODEL = os.getenv('AGNO_MODEL') or os.getenv('DSH_MODEL') or 'deepseek-chat'
API_KEY = os.getenv('AGNO_API_KEY') or os.getenv('DSH_API_KEY') or ''
BASE_URL = os.getenv('AGNO_BASE_URL') or os.getenv('DSH_BASE_URL') or 'https://api.deepseek.com/v1'
THINKING = os.getenv('AGNO_THINKING', 'true').strip().lower() not in {'0', 'false', 'off', 'disabled', 'no'}
PORT = int(os.getenv('AGNO_PORT', '5191'))
ALLOWED_ORIGINS = {'http://127.0.0.1:5190', 'http://localhost:5190', f'http://127.0.0.1:{PORT}', 'http://127.0.0.1:5325', 'http://localhost:5325'}
if os.getenv('AGNO_WEB_PORT'):
    web_port = int(os.environ['AGNO_WEB_PORT'])
    ALLOWED_ORIGINS.update(f'http://{host}:{web_port}' for host in ('127.0.0.1', 'localhost'))
MAX_FILE_BYTES = 10 * 1024 * 1024
