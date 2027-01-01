// A slider with its name before it and its value after it, on one line: the row of the FX tab,
// of the fog and of the sound mixer (.fx-slider in style.css). The value is read in the output
// returned, whose id is the id of the slider followed by Value, as for the sliders written in index.html.
export function sliderRow(parent, id, title, input) {
  Object.assign(input, {id, className: 'slider'});
  const label = Object.assign(document.createElement('label'), {htmlFor: id, textContent: title});
  const output = Object.assign(document.createElement('output'), {id: id + 'Value'});
  output.htmlFor.add(id);
  const row = Object.assign(document.createElement('div'), {className: 'fx-slider'});
  row.append(label, input, output);
  parent.append(row);
  return output;
}
