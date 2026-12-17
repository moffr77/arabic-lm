/* موديل عربي صغير — واجهة التوليد (نسخة ٤).
   الأوزان ١٩ ملف. الواجهة (الأزرار والأمثلة) مكتوبة في الـHTML، فظهورها مش
   متوقف على الجافاسكريبت. التحميل بيمر على الكاش بتاع المتصفح، فالتاني بيفتح
   بسرعة وبيشتغل من غير نت. */
(function () {
  'use strict';

  var PARTS = ["model-1.js", "model-2.js", "model-3.js", "model-4.js", "model-5.js", "model-6.js", "model-7.js", "model-8.js", "model-9.js", "model-10.js", "model-11.js", "model-12.js", "model-13.js", "model-14.js", "model-15.js", "model-16.js", "model-17.js", "model-18.js", "model-19.js"];
  var EXAMPLES = ['في يوم من الأيام', 'كان', 'قال لي'];
  var NTOK = 56, MINTOK = 18, TEMP = 0.72, TOPK = 30;
  var TRIES = 3, SLOW_MS = 12000, CACHE = 'ar-lm-4', V = '4';
  var STOPS = '.!؟،:؛';

  var inp = document.getElementById('inp');
  var btn = document.getElementById('go');
  var outEl = document.getElementById('out');
  var outP = document.getElementById('outp');
  var outC = document.getElementById('outc');
  var metaEl = document.getElementById('meta');
  var errEl = document.getElementById('err');
  var exEl = document.getElementById('examples');
  var barWrap = document.getElementById('barwrap');
  var bar = document.getElementById('bar');
  var copyBtn = document.getElementById('copy');

  var engine = null, busy = false, booting = false, ready = false, wantRun = false, lastFull = '';

  window.LM_UI_OK = true;

  /* أرقام عربي-هندي */
  var AR = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  function ar(n) {
    return String(n).replace(/[0-9]/g, function (d) { return AR[+d]; });
  }
  function arText(s) {
    return String(s).replace(/[0-9]/g, function (d) { return AR[+d]; });
  }

  function setErr(msg) { errEl.textContent = msg; errEl.hidden = false; }
  function clearErr() { errEl.textContent = ''; errEl.hidden = true; }
  function setBtn(text) { btn.textContent = text; }
  function setMeta(t) { metaEl.textContent = t; }
  function setBar(frac) {
    if (!barWrap || !bar) return;
    if (frac === null) { barWrap.hidden = true; bar.style.width = '0%'; return; }
    barWrap.hidden = false;
    bar.style.width = String(Math.round(frac * 100)) + '%';
  }
  function showOut(prompt, cont) {
    lastFull = cont ? (prompt + ' ' + cont) : prompt;
    if (outP) outP.textContent = prompt ? (prompt + ' ') : '';
    if (outC) outC.textContent = cont || '';
    if (!outC) outEl.textContent = cont || '';
  }
  function yieldUI() { return new Promise(function (r) { setTimeout(r, 0); }); }

  /* ---------- الأمثلة: موجودة في الـHTML ---------- */
  function wireExamples() {
    var chips = exEl ? exEl.getElementsByClassName('chip') : [];
    for (var i = 0; i < chips.length; i++) {
      (function (b) {
        b.addEventListener('click', function () {
          inp.value = b.getAttribute('data-p') || b.textContent || '';
          run();
        });
      })(chips[i]);
    }
  }

  /* ---------- تحميل الأوزان: كاش المتصفح، وإلا شبكة، وإلا سكريبت ---------- */
  function execText(txt) { (new Function(txt))(); }

  function getText(src) {
    if (!window.fetch) return Promise.resolve(null);
    var p;
    if (window.caches && window.Response) {
      p = caches.open(CACHE).then(function (c) {
        return c.match(src).then(function (hit) {
          if (hit) return hit.text();
          return fetch(src, { cache: 'force-cache' }).then(function (r) {
            if (!r.ok) return null;
            return r.text().then(function (txt) {
              try { c.put(src, new Response(txt)); } catch (e) {}
              return txt;
            });
          });
        });
      });
    } else {
      p = fetch(src).then(function (r) { return r.ok ? r.text() : null; });
    }
    return p.catch(function () { return null; });
  }

  function loadScriptTag(src) {
    return new Promise(function (resolve, reject) {
      var attempt = 0;
      function once() {
        attempt++;
        var s = document.createElement('script');
        var settled = false;
        s.onload = function () { if (settled) return; settled = true; resolve(); };
        s.onerror = function () {
          if (settled) return; settled = true;
          s.onload = s.onerror = null;
          if (attempt < TRIES) { setTimeout(once, 300 * attempt); return; }
          reject(new Error('مش قادر أحمّل ' + src + ' بعد ' + ar(TRIES) + ' محاولات. يمكن النت قطع.'));
        };
        s.src = src + '?v=' + V + '.' + String(attempt);
        document.head.appendChild(s);
      }
      once();
    });
  }

  async function loadPart(src) {
    var txt = await getText(src);
    if (txt && txt.length > 1000) { execText(txt); return; }
    await loadScriptTag(src);
  }
  function assemble() {
    var parts = window.LM_PARTS || [];
    var meta = window.LM_META || {};
    var config = meta.config || null, vocab = meta.vocab || null, merges = meta.merges || null, tensors = {};
    for (var i = 0; i < PARTS.length; i++) {
      var p = parts[i];
      if (!p) throw new Error('ناقص جزء من الموديل رقم ' + String(i + 1) + '.');
      if (p.tensors) for (var k in p.tensors) if (p.tensors.hasOwnProperty(k)) tensors[k] = p.tensors[k];
    }
    var _ks = Object.keys(tensors);
    for (var _i = 0; _i < _ks.length; _i++) {
      var _k = _ks[_i], _p = _k.indexOf('|');
      if (_p > 0) { var _b = _k.slice(0, _p), _t = tensors[_b];
        if (_t) { _t.q += tensors[_k].q; _t.shape = [_t.shape[0] + tensors[_k].shape[0], _t.shape[1]]; delete tensors[_k]; } }
    }
    if (!config || !vocab || !merges) throw new Error('بيانات الموديل ناقصة.');
    return { config: config, vocab: vocab, merges: merges, tensors: tensors };
  }

  /* ---------- المحرك ---------- */
  function makeEngine(M) {
    var C = M.config, V = C.V, d = C.d, nh = C.nh, nl = C.nl, ctx = C.ctx, hd = d / nh, ml = 4 * d;
    var W = {}, k, t, bin, n, f, i, j;
    for (k in M.tensors) {
      if (!M.tensors.hasOwnProperty(k)) continue;
      t = M.tensors[k];
      if (!t || typeof t.q !== 'string') throw new Error('الوزن ' + k + ' مش موجود في الملفات.');
      bin = atob(t.q);
      n = bin.length;
      f = new Float32Array(n);
      for (i = 0; i < n; i++) { var v = bin.charCodeAt(i); v = v > 127 ? v - 256 : v; f[i] = v * t.s / 127; }
      W[k] = { w: f, r: t.shape[0], c: t.shape[1] };
    }
    var need = ['tok.weight', 'pos.weight', 'lnf.weight', 'lnf.bias', 'head.weight'];
    for (i = 0; i < need.length; i++) if (!W[need[i]]) throw new Error('الوزن ' + need[i] + ' مش موجود.');

    var vocab = M.vocab, tok2id = {};
    for (i = 0; i < vocab.length; i++) tok2id[vocab[i]] = i;
    var ranks = new Map();
    M.merges.forEach(function (p, idx) { ranks.set(p[0] + '\u0001' + p[1], idx); });
    var cache = new Map();

    function encWord(w) {
      var tk = ['▁'].concat(Array.from(w));
      while (tk.length > 1) {
        var best = null, bi = -1;
        for (var q = 0; q < tk.length - 1; q++) {
          var r = ranks.get(tk[q] + '\u0001' + tk[q + 1]);
          if (r !== undefined && (best === null || r < best)) { best = r; bi = q; }
        }
        if (best === null) break;
        tk = tk.slice(0, bi).concat([tk[bi] + tk[bi + 1]]).concat(tk.slice(bi + 2));
      }
      return tk.map(function (z) { return tok2id[z] !== undefined ? tok2id[z] : 0; });
    }
    function encode(text) {
      var ids = [], words = text.split(/\s+/).filter(function (w) { return w.length; });
      for (var q = 0; q < words.length; q++) {
        var w = words[q], e = cache.get(w);
        if (!e) { e = encWord(w); cache.set(w, e); }
        for (var z = 0; z < e.length; z++) ids.push(e[z]);
      }
      return ids;
    }
    function decode(ids) {
      var s = '';
      for (var q = 0; q < ids.length; q++) s += (vocab[ids[q]] !== undefined ? vocab[ids[q]] : '');
      s = s.split('▁').join(' ');
      return s.replace(/[\u0660-\u0669]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x0660); });
    }
    function matvec(o, w, r, c, x) {
      for (var a = 0; a < r; a++) { var s = 0, b = a * c; for (var q = 0; q < c; q++) s += w[b + q] * x[q]; o[a] = s; }
    }
    function layernorm(x, g, b, n2) {
      var m = 0, q;
      for (q = 0; q < n2; q++) m += x[q]; m /= n2;
      var vv = 0;
      for (q = 0; q < n2; q++) { var tt = x[q] - m; vv += tt * tt; } vv /= n2;
      var inv = 1 / Math.sqrt(vv + 1e-5);
      for (q = 0; q < n2; q++) x[q] = (x[q] - m) * inv * g[q] + b[q];
    }
    function gelu(z) { return 0.5 * z * (1 + Math.tanh(0.7978845608 * (z + 0.044715 * z * z * z))); }

    var K = [], Vv = [], Qb = new Float32Array(d), attn = new Float32Array(d),
      proj = new Float32Array(d), hid = new Float32Array(ml), mlp = new Float32Array(d),
      xn = new Float32Array(d), qkv = new Float32Array(3 * d);
    for (var L0 = 0; L0 < nl; L0++) { K.push(new Float32Array(ctx * d)); Vv.push(new Float32Array(ctx * d)); }

    var state = { n: 0 };
    function reset() { state.n = 0; }

    function step(id) {
      var tpos = state.n;
      var x = new Float32Array(d), q, L, h, jj, s2;
      var te = W['tok.weight'].w, pe = W['pos.weight'].w;
      for (jj = 0; jj < d; jj++) x[jj] = te[id * d + jj] + pe[tpos * d + jj];
      for (L = 0; L < nl; L++) {
        var p = 'blocks.' + L + '.';
        for (jj = 0; jj < d; jj++) xn[jj] = x[jj];
        layernorm(xn, W[p + 'ln1.weight'].w, W[p + 'ln1.bias'].w, d);
        matvec(qkv, W[p + 'attn.qkv.weight'].w, 3 * d, d, xn);
        var KL = K[L], VL = Vv[L];
        for (jj = 0; jj < d; jj++) { KL[tpos * d + jj] = qkv[d + jj]; VL[tpos * d + jj] = qkv[2 * d + jj]; }
        attn.fill(0);
        for (h = 0; h < nh; h++) {
          var off = h * hd, mx = -1e30;
          var sc = new Float32Array(tpos + 1);
          for (s2 = 0; s2 <= tpos; s2++) {
            var dot = 0;
            for (jj = 0; jj < hd; jj++) dot += qkv[off + jj] * KL[s2 * d + off + jj];
            sc[s2] = dot / Math.sqrt(hd); if (sc[s2] > mx) mx = sc[s2];
          }
          var sum = 0;
          for (s2 = 0; s2 <= tpos; s2++) { sc[s2] = Math.exp(sc[s2] - mx); sum += sc[s2]; }
          for (s2 = 0; s2 <= tpos; s2++) {
            var a = sc[s2] / sum;
            for (jj = 0; jj < hd; jj++) attn[off + jj] += a * VL[s2 * d + off + jj];
          }
        }
        matvec(proj, W[p + 'attn.proj.weight'].w, d, d, attn);
        for (jj = 0; jj < d; jj++) x[jj] += proj[jj];
        for (jj = 0; jj < d; jj++) xn[jj] = x[jj];
        layernorm(xn, W[p + 'ln2.weight'].w, W[p + 'ln2.bias'].w, d);
        matvec(hid, W[p + 'mlp.fc.weight'].w, ml, d, xn);
        for (jj = 0; jj < ml; jj++) hid[jj] = gelu(hid[jj]);
        matvec(mlp, W[p + 'mlp.proj.weight'].w, d, ml, hid);
        for (jj = 0; jj < d; jj++) x[jj] += mlp[jj];
      }
      layernorm(x, W['lnf.weight'].w, W['lnf.bias'].w, d);
      var logits = new Float32Array(V);
      matvec(logits, W['head.weight'].w, V, d, x);
      state.n++;
      return logits;
    }

    function topSample(logits, temp, topk) {
      var idx = Array.from(logits.keys()).sort(function (a, b) { return logits[b] - logits[a]; }).slice(0, topk);
      var mx = -1e30, i2;
      for (i2 = 0; i2 < idx.length; i2++) if (logits[idx[i2]] > mx) mx = logits[idx[i2]];
      var sum = 0;
      var pr = idx.map(function (i3) { var e = Math.exp((logits[i3] - mx) / temp); sum += e; return e; });
      var r = Math.random() * sum;
      for (var j3 = 0; j3 < idx.length; j3++) { r -= pr[j3]; if (r <= 0) return idx[j3]; }
      return idx[0];
    }

    /* توكن ورا توكن، مع وقفة قصيرة كل توكن عشان الواجهة ترسم وما تتعلّقش */
    function generate(prompt, ntok, temp, topk, onTok, shouldStop) {
      var ids = encode(prompt);
      if (!ids.length) ids = [tok2id['▁'] !== undefined ? tok2id['▁'] : 1];
      reset();
      for (var q = 0; q < ids.length; q++) step(ids[q]);
      var out = [], last = ids[ids.length - 1];
      return (async function () {
        for (var i4 = 0; i4 < ntok; i4++) {
          var lg = step(last);
          var nx = topSample(lg, temp, topk);
          out.push(nx); last = nx;
          var sofar = decode(out);
          onTok(sofar);
          if (shouldStop && shouldStop(out.length, sofar)) break;
          await yieldUI();
        }
        return decode(out);
      })();
    }

    return { encode: encode, decode: decode, step: step, reset: reset, generate: generate };
  }
  /* ---------- التشغيل ---------- */
  async function boot() {
    if (booting) return;
    booting = true;
    clearErr();
    ready = false;
    engine = null;
    window.LM_PARTS = [];
    var done = 0;
    setBtn('بيحمل...');
    setBar(0);
    setMeta('بنحمّل الأوزان مرة واحدة بس — أول مرة بس');
    try {
      await Promise.all(PARTS.map(function (src) {
        return loadPart(src).then(function () {
          done++;
          setBar(done / PARTS.length);
          setMeta('بنحمّل الأوزان ' + ar(done) + '/' + ar(PARTS.length));
        });
      }));
      var got = (window.LM_PARTS || []).length;
      if (got !== PARTS.length) {
        throw new Error('وصل ' + ar(got) + ' جزء من ' + ar(PARTS.length) + ' — ناقص. اضغط «جرّب تاني».');
      }
      var data = assemble();
      engine = makeEngine(data);
      ready = true;
      setBar(null);
      setBtn('كمّل');
      setMeta('جاهز');
      clearErr();
      if (wantRun) { wantRun = false; run(); }
    } catch (e) {
      engine = null; ready = false;
      setBar(null);
      setBtn('جرّب تاني');
      setMeta('');
      setErr('الموديل ما اتحمّلش: ' + ((e && e.message) || e));
    } finally {
      booting = false;
    }
  }

  function endsSentence(t) {
    var s = String(t).replace(/[\s"»«]+$/, '');
    if (!s) return false;
    return STOPS.indexOf(s.charAt(s.length - 1)) >= 0;
  }
  function clean(t) {
    return arText(String(t).replace(/^[\s،.,؛:»«]+/, ''));
  }
  function tidy(t) {
    var s = clean(t);
    if (!endsSentence(s)) {
      var i = s.lastIndexOf(' ');
      if (i > 0) s = s.slice(0, i) + '…';
    }
    return s;
  }

  async function run() {
    if (busy) return;
    if (!engine) { wantRun = true; if (!booting) boot(); else setMeta('لسه بنحمّل — هيكمّل أول ما يخلص'); return; }
    var p = (inp.value || '').trim();
    if (!p) p = EXAMPLES[0];
    inp.value = p;
    busy = true;
    clearErr();
    if (copyBtn) copyBtn.hidden = true;
    showOut(p, '');
    setMeta('');
    setBtn('بيحسب...');
    var t0 = Date.now();
    try {
      var raw = await engine.generate(p, NTOK, TEMP, TOPK, function (partial) {
        showOut(p, clean(partial));
      }, function (n, sofar) {
        return n >= MINTOK && endsSentence(sofar);
      });
      var text = tidy(raw || '');
      if (!text) {
        showOut(p, '');
        setErr('الموديل ما طلّعش كلام للبداية دي. جرّب بداية تانية أو أطول شوية.');
      } else {
        showOut(p, text);
        if (copyBtn) copyBtn.hidden = false;
      }
      var secs = ((Date.now() - t0) / 1000).toFixed(1);
      setMeta(ar(secs).replace('.', '٫') + ' ثانية');
    } catch (e) {
      showOut(p, '');
      setMeta('');
      setErr('حصل خطأ وأنا بكمّل الجملة: ' + ((e && e.message) || e));
    } finally {
      busy = false;
      setBtn(ready ? 'كمّل' : 'جرّب تاني');
    }
  }

  function copyText() {
    var t = lastFull;
    if (!t) return;
    function ok() { if (copyBtn) { copyBtn.textContent = 'اتنسخ ✓'; setTimeout(function () { copyBtn.textContent = 'انسخ النص'; }, 1800); } }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(t).then(ok, fallback);
    } else { fallback(); }
    function fallback() {
      try {
        var ta = document.createElement('textarea');
        ta.value = t; ta.style.position = 'fixed'; ta.style.top = '-1000px';
        document.body.appendChild(ta); ta.select(); document.execCommand('copy');
        document.body.removeChild(ta); ok();
      } catch (e) { setErr('المتصفح رفض النسخ. امسك النص بإيدك وانسخه.'); }
    }
  }

  wireExamples();
  btn.addEventListener('click', function () {
    if (!ready && !booting) { wantRun = true; boot(); return; }
    run();
  });
  if (copyBtn) copyBtn.addEventListener('click', copyText);
  if (inp) inp.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); run(); }
  });

  boot();
})();
