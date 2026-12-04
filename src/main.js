import './styles.css';
import App from './ui/App.js';

const app = new App({
  stage: document.getElementById('stage'),
  root: document.getElementById('app'),
  base: import.meta.env.BASE_URL,
});
app.init().catch((err) => {
  console.error(err);
  document.body.insertAdjacentHTML('beforeend', `<div class="ls-loading"><div>Could not start: ${String(err.message).replace(/</g, '&lt;')}</div></div>`);
});
window.ligandscape = app;
