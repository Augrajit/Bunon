import {createRoot} from 'react-dom/client';
import {Step4D} from './Step4D';
import './studyD.css';

// ?mode=light | dark (direction d, STYLE_GUIDE.md)
const mode = new URLSearchParams(location.search).get('mode') === 'dark' ? 'dark' : 'light';
document.documentElement.dataset.mode = mode;
createRoot(document.getElementById('root')!).render(<Step4D mode={mode} />);
