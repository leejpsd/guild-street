// Changed for Guild Street: the bridge page asks for all it needs at once, not one file after another. See shared/runtime-fixes/README.md.
//
// A caller loads this page in a hidden frame and waits for it. As published, its one script
// imported the next, that one the next, then came the manifest, the site's own module and what
// that imports: nine files one after another, so a connection that takes a second for a file took
// nine for the page. Here everything that is known by name starts together, and serveActionBridge()
// finds it on its way: the runtime's modules, the manifest beside the page and the site's module,
// bridge-actions.js (the only name the build accepts). It is used only if the manifest names it.
const beside = (name) => new URL(name, document.baseURI).href;
const manifest = fetch(beside("agent-manifest.json"));
manifest.catch(() => {});   // serveActionBridge() says what went wrong
import(beside("bridge-actions.js")).catch(() => {});
for (const name of ["actions", "form-actions", "discovered-actions", "web-crypto", "trusted-types"]) {
  import(`./${name}.js`).catch(() => {});
}
import("./action-transport.js")
  .then(({ serveActionBridge }) => serveActionBridge(manifest))
  .catch(error => { document.body.textContent = `Action bridge error: ${error.message}`; });
