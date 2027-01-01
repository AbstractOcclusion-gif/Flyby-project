// index.html is the same for every place. This writes the place's name in it and makes
// the buttons of its starts from place.js: the Options lists, which the start screen shows too.
// Inland it hides what needs Collioure's sea, its port or its road (marked data-coast).
export function placeMenus($, place) {
  document.title = 'Flyby 17 · ' + place.name;
  document.querySelector('#splash span').textContent = 'Loading ' + place.name + '…';
  $('walkStart').textContent = 'Walk ' + place.name;
  $('driveStart').textContent = 'Drive ' + place.name;
  $('skyDate').before(place.name);
  $('regionTitle').textContent = place.region;
  const buttons = (parent, prefix, names) =>
    $(parent).replaceChildren(
      ...Object.entries(names).map(([id, label]) => {
        // Two controls with one id: the second never answers.
        if ($(prefix + id)) throw Error(`The start "${id}" of ${place.name} takes the id of another control`);
        return Object.assign(document.createElement('button'), {id: prefix + id, textContent: label});
      }),
    );
  // The flight starts that show a zone of mist stand in the Fog tab, the others in Options.
  const inFog = ([id]) => place.zoneViews?.includes(id);
  const flights = Object.entries(place.labels);
  buttons('zoneViews', '', Object.fromEntries(flights.filter(inFog)));
  buttons('regionStarts', '', Object.fromEntries(flights.filter((flight) => !inFog(flight))));
  const names = (starts) => Object.fromEntries(Object.entries(starts).map(([id, {label}]) => [id, label]));
  buttons('walkStops', 'walk-', names(place.walks));
  buttons('tourStops', 'start-', names(place.drives));
  if (place.coast) return;
  document.body.classList.add('inland');
  if (place.open) {
    document.body.classList.add('open');
    $('oceanTab').removeAttribute('data-coast');
  }
  // The named pockets of mist are Collioure's.
  [...$('fogPaths').children].find((b) => b.textContent.startsWith('D')).remove();
  const [, country] = $('driveLimit').options;
  country.textContent = 'Country · 40 km/h';
  $('driveLimit').add(new Option('Main road · 80 km/h', '80'));
}
