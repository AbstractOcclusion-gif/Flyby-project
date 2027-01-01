// The offline file: every place is in it, and the cards of the menu open them.
// The page of a place runs in a frame. Leaving it frees all it held.
const pages = [...document.querySelectorAll('.page')],
  menu = document.querySelector('main');
let frame;
window.flybyAsset = (key) => {
  const {dataset, textContent} = document.getElementById(key);
  return 'data:' + dataset.type + ';base64,' + textContent;
};
window.flybyPlaces = pages.map((page) => page.id);
window.flybyMenu = () => {
  frame?.remove();
  menu.hidden = false;
};
window.flybyOpen = (id) => {
  frame?.remove();
  menu.hidden = true;
  frame = document.createElement('iframe');
  frame.allow = 'fullscreen *; autoplay *';
  frame.srcdoc = JSON.parse(document.getElementById(id).textContent);
  document.body.append(frame);
  frame.onload = () => frame.contentWindow.focus();
};
for (const card of document.querySelectorAll('[data-place]'))
  card.onclick = (event) => {
    event.preventDefault();
    flybyOpen(card.dataset.place);
  };
document.body.classList.remove('loading');
if (pages.length === 1) flybyOpen(pages[0].id);
