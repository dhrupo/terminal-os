(function(){
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function runTypewriter(){
    var el = document.querySelector('.hero-name');
    if (!el || reduceMotion) return;
    var target = el.textContent;
    el.textContent = '';
    var i = 0;
    function tick(){
      el.textContent = target.slice(0, ++i);
      if (i < target.length) setTimeout(tick, 32);
    }
    tick();
  }
  runTypewriter();

  var progress = document.querySelector('.progress');
  function updateProgress(){
    if (!progress) return;
    var h = document.documentElement;
    var max = h.scrollHeight - h.clientHeight;
    var ratio = max > 0 ? h.scrollTop / max : 0;
    progress.style.transform = 'scaleX(' + ratio + ')';
  }
  window.addEventListener('scroll', updateProgress, { passive: true });
  window.addEventListener('resize', updateProgress);
  updateProgress();

  var toast = document.getElementById('toast');
  var toastTimer = null;
  function showToast(msg){
    if (!toast) return;
    toast.textContent = '// ' + msg;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function(){ toast.classList.remove('show'); }, 1800);
  }
  function copyWithTextarea(text){
    var t = document.createElement('textarea');
    t.value = text; t.setAttribute('readonly','');
    t.style.position = 'absolute'; t.style.left = '-9999px';
    document.body.appendChild(t); t.select();
    var copied = false;
    try { copied = document.execCommand('copy'); }
    finally { document.body.removeChild(t); }
    showToast(copied ? 'copied ' + text + ' ✓' : 'copy failed — ' + text);
  }
  function copy(text){
    if (!navigator.clipboard || !navigator.clipboard.writeText) { copyWithTextarea(text); return; }
    navigator.clipboard.writeText(text).then(
      function(){ showToast('copied ' + text + ' ✓'); },
      function(){ copyWithTextarea(text); }
    );
  }
  document.addEventListener('click', function(e){
    var el = e.target.closest('[data-copy]');
    if (!el) return;
    e.preventDefault();
    copy(el.getAttribute('data-copy'));
  });

  window.__site = { copy: copy, toast: showToast };

  var cheat = document.getElementById('cheatsheet');
  function openCheat(){ if (cheat && !cheat.open) cheat.showModal(); }
  function closeCheat(){ if (cheat && cheat.open) cheat.close(); }
  if (cheat) {
    cheat.addEventListener('click', function(e){
      if (e.target === cheat) closeCheat();
      if (e.target.matches('[data-close]')) closeCheat();
    });
  }

  document.addEventListener('click', function(e){
    if (e.target.closest('[data-open-cheatsheet]')) { e.preventDefault(); openCheat(); }
    if (e.target.closest('[data-open-palette]')) {
      e.preventDefault();
      if (window.__palette) window.__palette.open();
    }
  });

  var lastKey = '';
  var lastKeyAt = 0;
  document.addEventListener('keydown', function(e){
    var inField = ['INPUT','TEXTAREA'].indexOf(document.activeElement.tagName) !== -1;
    if (inField || document.activeElement.closest('#palette')) return;

    if (e.key === '?') { e.preventDefault(); openCheat(); return; }
    if (e.key === 'Escape') { closeCheat(); return; }
    if (e.key === 's' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      window.location.href = '/play/';
      return;
    }
    if (e.key === 'c' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      window.location.href = '/cv/';
      return;
    }

    if (e.key === 'g') { lastKey = 'g'; lastKeyAt = Date.now(); return; }
    if (e.key === 'h' && lastKey === 'g' && (Date.now() - lastKeyAt) < 1000) {
      lastKey = '';
      e.preventDefault();
      var home = document.getElementById('home');
      if (!home) { window.location.href = '/'; return; }
      home.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' });
    }
  });
})();
