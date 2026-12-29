# Flyby

[Play it here](https://abstractocclusion-gif.github.io/Flyby-project/), published on every push to `main`.

Free flight and a coast drive over Collioure, in Three.js. This project holds everything Flyby needs. It does not use the
ThreeJSCustomLibraries repository.

```
npm install
npm run dev     # opens Flyby in the browser
npm test
npm run build   # writes dist/Flyby.html, one file that runs offline
npm run site    # builds the web page in dist/
```

| Folder | What it holds |
| --- | --- |
| `bench/demo-flyby/` | The game and its Collioure data. [Data sources and credits](bench/demo-flyby/assets/COLLIOURE.md) |
| `src/`, other `bench/` folders | The library files Flyby uses, copied from ThreeJSCustomLibraries at `ff307f3`, at the same paths |
| `assets/` | The shared textures and models Flyby uses |
| `scripts/` | The offline build, and the scripts that made the Collioure data |
| `private-assets/` | Local models, never committed. [Which files](private-assets/README.md) |

Library fixes no longer arrive by themselves. As the paths match, a changed library file can be copied straight over.
