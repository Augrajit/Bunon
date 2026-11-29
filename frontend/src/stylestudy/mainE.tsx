import {createRoot} from 'react-dom/client';
import {Step4E} from './Step4E';
import './studyE.css';

// ?font=1 | 2 (pairing) and ?mode=light | dark (STYLE_GUIDE.md, study e)
const q = new URLSearchParams(location.search);
const mode = q.get('mode') === 'dark' ? 'dark' : 'light';
document.documentElement.dataset.mode = mode;
document.documentElement.dataset.font = q.get('font') === '2' ? '2' : '1';
createRoot(document.getElementById('root')!).render(<Step4E mode={mode} />);
