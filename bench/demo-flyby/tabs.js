// A bar of tab buttons over panels, of which one shows. tabs: the id of each button to the id of its panel.
// shown(name) runs after a change. Returns the function that shows the panel of a button.
export function bindTabs($, tabs, shown) {
  function show(name) {
    for (const id in tabs) {
      $(tabs[id]).hidden = id !== name;
      $(id).classList.toggle('selected', id === name);
    }
    shown(name);
  }
  for (const name in tabs) $(name).onclick = () => show(name);
  return show;
}
