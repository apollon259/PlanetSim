(function () {
  var f = document.getElementById('planetSimViewer'),
    t = document.getElementById('__viewer64').textContent,
    b = atob(t),
    u = new Uint8Array(b.length);
  for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  f.srcdoc = new TextDecoder('utf-8').decode(u);
})();
