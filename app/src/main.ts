import '@fontsource-variable/atkinson-hyperlegible-next/wght.css';
import { mount } from 'svelte';
import './styles/base.css';

// The small window over other programs shows only the call.
const small = location.pathname === '/call-window';
if (!small) await import('temml/dist/Temml-Local.css');
const { default: Page } = small ? await import('./CallWindow.svelte') : await import('./Root.svelte');

export default mount(Page, { target: document.getElementById('app')! });
