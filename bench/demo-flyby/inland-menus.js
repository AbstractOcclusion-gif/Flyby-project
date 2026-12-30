// index.html is written for Collioure. Inland, hide what needs its sea, its
// port or its road (marked data-coast), and name this place's own starts.
export function inlandMenus($, place) {
  document.body.classList.add('inland');
  if (place.open) {
    document.body.classList.add('open');
    $('oceanTab').removeAttribute('data-coast');
  }
  document.title = 'Flyby 17 · ' + place.name;
  document.querySelector('#splash span').textContent = 'Loading ' + place.name + '…';
  $('walkStart').textContent = 'Walk ' + place.name;
  // The named pockets of mist are Collioure's.
  [...$('fogPaths').children].find((b) => b.textContent.startsWith('D')).remove();
  $('driveStart').textContent = 'Drive ' + place.name;
  const [, country] = $('driveLimit').options;
  country.textContent = 'Country · 40 km/h';
  $('driveLimit').add(new Option('Main road · 80 km/h', '80'));
  $('skyDate').previousSibling.textContent = place.name;
  $('regionTitle').textContent = place.region;
  const buttons = (parent, prefix, names) =>
    $(parent).replaceChildren(
      ...Object.entries(names).map(([id, label]) =>
        Object.assign(document.createElement('button'), {id: prefix + id, textContent: label}),
      ),
    );
  buttons('regionStarts', '', place.labels);
  const names = (starts) => Object.fromEntries(Object.entries(starts).map(([id, {label}]) => [id, label]));
  buttons('walkStops', 'walk-', names(place.walks));
  buttons('tourStops', 'start-', names(place.drives));
}
