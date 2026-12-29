// The other places: in the offline file its shell opens them (scripts/offline-shell.html),
// on the site each has its own page beside Collioure's.
export function bindPlaces($, current, home) {
  const shell = parent !== window && parent.flybyOpen ? parent : null;
  const buttons = [...$('places').children];
  for (const button of buttons) {
    const {place} = button.dataset;
    button.disabled = place === current;
    button.classList.toggle('selected', button.disabled);
    button.hidden = !!shell && !shell.flybyPlaces.includes(place);
    button.onclick = () =>
      shell ? shell.flybyOpen(place) : location.assign((current === home ? './' : '../') + (place === home ? '' : place + '/'));
  }
  $('placeChoice').hidden = buttons.filter((button) => !button.hidden).length < 2;
}
