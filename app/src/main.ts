import '@fontsource-variable/atkinson-hyperlegible-next/wght.css';
import 'temml/dist/Temml-Local.css';
import { mount } from 'svelte';
import Root from './Root.svelte';
import './styles/base.css';

export default mount(Root, { target: document.getElementById('app')! });
