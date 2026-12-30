// Only these two builders own immutable child transforms. Visibility, shaders,
// shadows and instance buffers stay live. Restore before animating a child.
export function freezeStaticNetwork(root) {
  if (!root?.isGroup || (root.name !== 'trolleyWires' && root.name !== 'metroPermanent') ||
      Object.hasOwn(root, 'updateMatrixWorld')) return;

  const update = root.updateMatrixWorld, last = root.matrixWorld.clone(), nodes = [];
  let ready = false;
  function sync() {
    // Explicit world queries can have updated just one branch between frames.
    // Three leaves the auto-updated root dirty after such a query.
    if (ready && !root.matrixWorldNeedsUpdate) {
      root.updateWorldMatrix(false, false);
      if (last.equals(root.matrixWorld)) {
        root.matrixWorldNeedsUpdate = false;
        return;
      }
    }
    update.call(root, true);
    last.copy(root.matrixWorld);
    ready = true;
  }
  function restore() {
    if (root.updateMatrixWorld === sync) delete root.updateMatrixWorld;
    for (const node of nodes) {
      node.removeEventListener('childadded', restore);
      node.removeEventListener('childremoved', restore);
    }
    nodes.length = 0;
  }
  // Three child events don't bubble. Even a same-size nested replacement
  // must retire the shortcut; retain the original nodes for listener cleanup.
  root.traverse(node => {
    nodes.push(node);
    node.addEventListener('childadded', restore);
    node.addEventListener('childremoved', restore);
  });
  root.updateMatrixWorld = sync;
  return restore;
}
