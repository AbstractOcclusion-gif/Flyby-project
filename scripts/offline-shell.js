<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta
      name="viewport"
      content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover"
    />
    <link rel="icon" href="data:," />
    <title>Flyby 17</title>
    <style>
      html,
      body,
      iframe {
        margin: 0;
        width: 100%;
        height: 100%;
        border: 0;
        overflow: hidden;
        background: #0b3654;
      }
      iframe {
        position: fixed;
        inset: 0;
      }
      main {
        position: fixed;
        inset: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 14px;
        color: #fff;
        background: linear-gradient(#0b3654, #337193);
        font: 600 18px system-ui, sans-serif;
      }
      h1 {
        margin: 0 0 12px;
        font-size: 26px;
        letter-spacing: 5px;
      }
      button {
        width: min(320px, 80vw);
        padding: 18px;
        border: 0;
        border-radius: 14px;
        color: #16324a;
        background: #ffcd7a;
        font: inherit;
      }
      [hidden] {
        display: none;
      }
    </style>
  </head>
  <body>
    <main><h1>FLYBY 17</h1></main>
    <!-- pages -->
    <!-- assets -->
    <script>
      /* licenses */
      // The page of a place runs in a frame. Leaving it frees all it held.
      const pages = [...document.querySelectorAll('.page')],
        menu = document.querySelector('main');
      let frame;
      window.flybyAsset = (key) => {
        const {dataset, textContent} = document.getElementById(key);
        return 'data:' + dataset.type + ';base64,' + textContent;
      };
      window.flybyPlaces = pages.map((page) => page.id);
      window.flybyOpen = (id) => {
        frame?.remove();
        menu.hidden = true;
        frame = document.createElement('iframe');
        frame.allow = 'fullscreen *; autoplay *';
        frame.srcdoc = JSON.parse(document.getElementById(id).textContent).html;
        document.body.append(frame);
        frame.onload = () => frame.contentWindow.focus();
      };
      for (const page of pages) {
        const button = document.createElement('button');
        button.textContent = JSON.parse(page.textContent).name;
        button.onclick = () => flybyOpen(page.id);
        menu.append(button);
      }
      if (pages.length === 1) flybyOpen(pages[0].id);
    </script>
  </body>
</html>
