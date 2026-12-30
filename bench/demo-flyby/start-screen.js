// Where to start in this place, and how: in the air, on a road or on foot.
// It is made of the buttons the menus already have, so their starts are its starts.
// The way back to the other places: in the offline file its shell shows them
// (scripts/offline-shell.html), on the site they are the page above this one.
//
// ground.on(): whether a drive or a walk is going on. ground.leave() ends it.
// pause(): holds the flight, and returns what lets it go on. close(): shuts every panel.
export function createStartScreen($, {place, ground, fly, pause, close}) {
  const screen = $('start'),
    shell = parent !== window && parent.flybyMenu ? parent : null;
  const stopsOf = {
    fly: () => Object.keys(place.routes).map($),
    drive: () => [...$('tourStops').children],
    walk: () => [...$('walkStops').children],
  };
  let resume;
  const starters = {drive: $('driveStart'), walk: $('walkStart')};

  async function go(way, stop) {
    close();
    const {id} = stop;
    if (way === 'fly') {
      if (ground.on()) ground.leave();
      stop.click();
      return fly();
    }
    const there = ground.on() && document.body.classList.contains('walking') === (way === 'walk');
    if (!there) {
      if (ground.on()) ground.leave();
      await starters[way].onclick();
    }
    // The start may have failed, or the page may have been left meanwhile.
    if (ground.on()) $(id).click();
  }
  function back() {
    close();
    resume?.();
  }
  function show() {
    close();
    resume = pause();
    for (const list of screen.querySelectorAll('[data-way]')) {
      const {way} = list.dataset;
      list.querySelector('div').replaceChildren(
        ...stopsOf[way]().map((stop) =>
          Object.assign(document.createElement('button'), {textContent: stop.textContent, onclick: () => go(way, stop)}),
        ),
      );
    }
    screen.hidden = false;
  }
  $('startName').textContent = place.name;
  $('closeStart').onclick = back;
  $('places').onclick = () => (screen.hidden ? show() : back());
  $('changePlace').onclick = () => (shell ? shell.flybyMenu() : location.assign('../'));
  $('changePlace').hidden = !!shell && shell.flybyPlaces.length < 2;
  return {show};
}
