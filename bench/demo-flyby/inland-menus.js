// index.html is written for Collioure. Inland, hide what needs its sea, its
// port or its road (marked data-coast), and name this place's own starts.
export function inlandMenus($, place) {
  document.body.classList.add('inland');
  document.title = 'Flyby 17 · ' + place.name;
  document.querySelector('#splash span').textContent = 'Loading ' + place.name + '…';
  $('walkStart').textContent = 'Walk ' + place.name;
  $('skyDate').previousSibling.textContent = place.name;
  $('regionTitle').textContent = place.region;
  const buttons = (parent, prefix, names) =>
    $(parent).replaceChildren(
      ...Object.entries(names).map(([id, label]) =>
        Object.assign(document.createElement('button'), {id: prefix + id, textContent: label}),
      ),
    );
  buttons('regionStarts', '', place.labels);
  buttons('walkStops', 'walk-', Object.fromEntries(Object.entries(place.walks).map(([id, {label}]) => [id, label])));
}
