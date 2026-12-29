# Flyby

Free flight and a coast drive over Collioure, in Three.js. This project holds everything Flyby needs. It does not use the
ThreeJSCustomLibraries repository.

```
npm install
npm run dev     # opens /bench/demo-flyby/
npm test
npm run build   # writes dist/Flyby.html, one file that runs offline
```

| Folder | What it holds |
| --- | --- |
| `bench/demo-flyby/` | The game and its Collioure data. [Data sources and credits](bench/demo-flyby/assets/COLLIOURE.md) |
| `src/`, other `bench/` folders | The library files Flyby uses, copied from ThreeJSCustomLibraries at `ff307f3`, at the same paths |
| `assets/` | The shared textures and models Flyby uses |
| `scripts/` | The offline build, and the scripts that made the Collioure data |
| `private-assets/` | Local models, never committed. [Which files](private-assets/README.md) |

Library fixes no longer arrive by themselves. As the paths match, a changed library file can be copied straight over.
