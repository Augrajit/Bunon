import {createRoot} from 'react-dom/client';
import {Step4} from './Step4';
import './study.css';

// ?theme=a (light, teal) | b (light, indigo) | c (restrained dark); STYLE_GUIDE.md.
const theme = new URLSearchParams(location.search).get('theme') ?? 'a';
document.documentElement.dataset.theme = ['a', 'b', 'c'].includes(theme) ? theme : 'a';

createRoot(document.getElementById('root')!).render(<Step4 />);
