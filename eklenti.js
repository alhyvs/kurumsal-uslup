/* Eski Outlook sürümleri Internet Explorer 11 motoru kullandığı için kod bilerek ES5 yazıldı. */
(function () {
  "use strict";
  var MODEL = "gemini-3.5-flash-lite";
  var ADRES = "https://generativelanguage.googleapis.com/v1beta/models/" + MODEL + ":generateContent";
  var YAZI = "margin:0;font-family:Calibri,sans-serif;font-size:11pt;color:black";
  var AZAMI = 20000;
  var calisiyor = false;

  function el(id) { return document.getElementById(id); }
  function goster(id, acik) { el(id).style.display = acik ? "block" : "none"; }
  function durum(metin, tur) { el("durum").className = tur || ""; el("durum").innerText = metin; }

  function bitti(metin, tur) {
    calisiyor = false;
    el("calistir").disabled = false;
    durum(metin, tur);
  }

  /* ---------- metin işlemleri ---------- */

  function duzle(s) {
    return s.replace(/\u00a0/g, " ").replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/^\s+|\s+$/g, "");
  }

  var BLOK = /^(P|DIV|LI|H[1-6]|UL|OL|BLOCKQUOTE|PRE|TR)$/;

  function dugumMetni(n) {
    var s = "", i, c;
    if (n.nodeType === 3) return n.nodeValue.replace(/[\r\n\t ]+/g, " ");
    if (n.nodeType !== 1 || /^(STYLE|SCRIPT|HEAD|TITLE)$/.test(n.nodeName)) return "";
    if (n.nodeName === "BR") return "\n";
    for (i = 0; i < n.childNodes.length; i++) {
      c = n.childNodes[i];
      s += dugumMetni(c);
    }
    if (n.nodeName === "LI") s = "- " + s.replace(/^\s+/, "");
    if (BLOK.test(n.nodeName)) s = "\n" + s.replace(/^ +/, "") + "\n";
    return s;
  }

  function htmlBelge(html) { return new DOMParser().parseFromString(html, "text/html"); }

  function kacis(s) { return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }

  function paragraflar(metin) {
    var a = metin.split("\n"), o = "", i;
    for (i = 0; i < a.length; i++) {
      o += '<p class="MsoNormal" style="' + YAZI + '">' + (a[i].replace(/\s/g, "") ? kacis(a[i]) : "&nbsp;") + "</p>";
    }
    return o;
  }

  function sinirMi(n) {
    if (n.nodeType !== 1) return false;
    var sec = '[name="_MailAutoSig"],[name="_MailOriginal"],#Signature,#divRplyFwdMsg,#appendonsend';
    if (n.querySelector(sec)) return true;
    if (/^(Signature|divRplyFwdMsg|appendonsend)$/.test(n.id || "")) return true;
    return /^\s*((Kimden|Gönderen|From)\s*:|-{3,}\s*(Özgün|Orijinal|Original))/.test(dugumMetni(n).replace(/\u00a0/g, " "));
  }

  /* Yazılan bölümü imzadan ve alıntılanan eski iletiden ayırır. */
  function govdeAyir(html) {
    var d = htmlBelge(html), kap = d.body, tek, i, n, yazilan = [], metin = "";
    for (;;) {
      tek = null;
      for (i = 0; i < kap.childNodes.length; i++) {
        n = kap.childNodes[i];
        if (n.nodeType === 3 && !/\S/.test(n.nodeValue)) continue;
        if (n.nodeType === 8) continue;
        if (tek || n.nodeName !== "DIV" || sinirKendisi(n)) { tek = null; break; }
        tek = n;
      }
      if (!tek) break;
      kap = tek;
    }
    for (i = 0; i < kap.childNodes.length; i++) {
      n = kap.childNodes[i];
      if (sinirMi(n)) break;
      yazilan.push(n);
      metin += dugumMetni(n);
    }
    return { belge: d, kap: kap, yazilan: yazilan, metin: duzle(metin) };
  }

  function sinirKendisi(n) { return /^(Signature|divRplyFwdMsg|appendonsend)$/.test(n.id || ""); }

  function govdeKur(ayrik, yeni) {
    var tut = ayrik.belge.createElement("div"), son = null, i, d = ayrik.yazilan;
    tut.innerHTML = paragraflar(yeni) + '<p class="MsoNormal" style="' + YAZI + '">&nbsp;</p>';
    if (d.length) son = d[d.length - 1].nextSibling;
    for (i = 0; i < d.length; i++) ayrik.kap.removeChild(d[i]);
    while (tut.firstChild) ayrik.kap.insertBefore(tut.firstChild, son);
    return ayrik.belge.documentElement.outerHTML;
  }

  function resimVar(html) { return /<img|<v:imagedata/i.test(html); }
  function tabloVar(html) { return /<table/i.test(html); }

  /* hepsi=false iken satır başındaki "1." ve "(1)" gibi sıra numaraları atlanır. */
  function sayilar(s, hepsi) {
    var re = /\d+(?:[.,\/:\-]\d+)*/g, m, o = {}, once, sonra;
    s = "\n" + s + " ";
    while ((m = re.exec(s))) {
      once = s.charAt(m.index - 1); sonra = s.charAt(m.index + m[0].length);
      if (!hepsi && m[0].length <= 2 && ((once === "\n" && /[.)]/.test(sonra)) || (once === "(" && sonra === ")"))) continue;
      o[m[0]] = 1;
    }
    return o;
  }

  function sayiFarki(eski, yeni) {
    var a = sayilar(eski), b = sayilar(yeni), aTum = sayilar(eski, true), bTum = sayilar(yeni, true), k, o = [];
    for (k in a) if (!bTum[k]) o.push("Çıkmış: " + k);
    for (k in b) if (!aTum[k]) o.push("Eklenmiş: " + k);
    return o;
  }

  function kunyeVar(s) { return /\b(19|20)\d\d\/\d+/.test(s) && /\sK(\.|arar)/.test(s); }

  /* ---------- Gemini ---------- */

  function duzelt(anahtar, metin, tamam, hata) {
    var x = new XMLHttpRequest();
    x.open("POST", ADRES, true);
    x.timeout = 90000;
    x.setRequestHeader("Content-Type", "application/json");
    x.setRequestHeader("x-goog-api-key", anahtar);
    x.onload = function () {
      var y = null, a, i, s = "";
      try { y = JSON.parse(x.responseText); } catch (e) { y = null; }
      if (x.status !== 200) {
        a = y && y.error && y.error.message ? y.error.message : "";
        if (x.status === 401 || x.status === 403 || /API key/i.test(a)) return hata("API anahtarı kabul edilmedi. Aşağıdan yeniden girin. " + a, true);
        if (x.status === 429 || x.status === 503) return hata("Servis yoğun ya da kullanım sınırı doldu. Biraz sonra yeniden deneyin.");
        return hata("Servis hatası (" + x.status + "). " + a);
      }
      a = y && y.candidates && y.candidates[0];
      if (!a || a.finishReason !== "STOP" || !a.content || !a.content.parts) return hata("Yanıt tamamlanmadı. Metni bölerek deneyin.");
      for (i = 0; i < a.content.parts.length; i++) if (!a.content.parts[i].thought) s += a.content.parts[i].text || "";
      s = duzle(s);
      if (!s) return hata("Servisten boş yanıt geldi.");
      tamam(s);
    };
    x.onerror = function () { hata("Bağlantı kurulamadı. Ofis ağı generativelanguage.googleapis.com adresini engelliyor olabilir."); };
    x.ontimeout = function () { hata("Yanıt gelmedi. Yeniden deneyin."); };
    x.send(JSON.stringify({
      systemInstruction: { parts: [{ text: USLUP }] },
      contents: [{ role: "user", parts: [{ text: "<metin>\n" + metin + "\n</metin>" }] }],
      generationConfig: { maxOutputTokens: 16000, thinkingConfig: { thinkingLevel: "low" } }
    }));
  }

  /* ---------- Outlook ---------- */

  function oku(tamam) {
    var ileti = Office.context.mailbox.item, H = Office.CoercionType.Html;
    if (!ileti.getSelectedDataAsync || !ileti.setSelectedDataAsync) return govdeOku();
    ileti.getSelectedDataAsync(H, function (r) {
      var v = r.status === "succeeded" ? r.value : null, html = v && v.sourceProperty !== "subject" ? v.data || "" : "";
      var t = html ? duzle(dugumMetni(htmlBelge(html).body)) : "";
      if (t) return tamam({ secim: true, html: html, metin: t });
      govdeOku();
    });
    function govdeOku() {
      ileti.body.getAsync(H, function (g) {
        if (g.status !== "succeeded") return tamam(null);
        var a = govdeAyir(g.value);
        tamam({ secim: false, html: g.value, metin: a.metin, ayrik: a });
      });
    }
  }

  function yaz(is, yeni) {
    var ileti = Office.context.mailbox.item, H = { coercionType: Office.CoercionType.Html };
    function sonuc(r) {
      if (r.status !== "succeeded") return bitti("Metin yazılamadı: " + (r.error && r.error.message), "hata");
      goster("onay", false);
      el("eski").innerText = is.metin; goster("eskiKutu", true);
      if (kunyeVar(yeni)) bitti("Metin düzeltildi. İçinde karar künyesi var, göndermeden önce kararları kaynağından kontrol edin.", "uyari");
      else bitti("Metin düzeltildi.", "tamam");
    }
    /* Beklerken metin değiştirildiyse üzerine yazılmaz. */
    oku(function (simdi) {
      if (!simdi || simdi.secim !== is.secim || simdi.metin !== is.metin) return bitti("Bu sırada metin ya da seçim değişti, dokunulmadı. Yeniden deneyin.", "uyari");
      if (is.secim) ileti.setSelectedDataAsync(paragraflar(yeni), H, sonuc);
      else ileti.body.setAsync(govdeKur(simdi.ayrik, yeni), H, sonuc);
    });
  }

  /* Sunucu ya da Outlook eskiyse iletiyi okuma izni gelmez; o zaman metin panele yapıştırılır, sonuç iletiye yazılır. */
  function iletiOkunur() {
    var b = Office.context.mailbox.item.body;
    return !!(b.getAsync && b.setAsync);
  }

  function kutudanCalistir(anahtar) {
    var metin = duzle(el("yapistir").value);
    goster("yapistirKutu", true);
    if (!metin) { el("yapistir").focus(); return durum("Metni iletiye değil aşağıdaki kutuya yapıştırıp düğmeye basın. Düzeltilmiş hâli imlecin olduğu yere yazılır."); }
    if (metin.length > AZAMI) return durum("Metin çok uzun. Bölüm bölüm deneyin.", "uyari");
    calisiyor = true; el("calistir").disabled = true;
    durum("Metin düzeltiliyor…");
    function ekle(yeni) {
      Office.context.mailbox.item.body.setSelectedDataAsync(paragraflar(yeni), { coercionType: Office.CoercionType.Html }, function (r) {
        if (r.status !== "succeeded") return bitti("Metin yazılamadı: " + (r.error && r.error.message), "hata");
        goster("onay", false); el("yapistir").value = "";
        el("eski").innerText = metin; goster("eskiKutu", true);
        if (kunyeVar(yeni)) bitti("Metin iletiye yazıldı. İçinde karar künyesi var, göndermeden önce kararları kaynağından kontrol edin.", "uyari");
        else bitti("Metin iletiye yazıldı.", "tamam");
      });
    }
    gonder(anahtar, metin, ekle);
  }

  function gonder(anahtar, metin, uygula) {
    duzelt(anahtar, metin, function (yeni) {
      var f = sayiFarki(metin, yeni);
      if (!f.length) return uygula(yeni);
      bitti("Düzeltilen metinde sayılar asıl metinle tutmuyor. İletiye dokunulmadı.", "uyari");
      el("fark").innerText = f.join("\n"); el("oneri").innerText = yeni;
      goster("onay", true);
      el("uygula").onclick = function () { uygula(yeni); };
    }, function (m, anahtarSorunu) {
      if (anahtarSorunu) goster("anahtarKutu", true);
      bitti(m, "hata");
    });
  }

  function calistir() {
    var anahtar = Office.context.roamingSettings.get("anahtar");
    if (calisiyor) return;
    goster("onay", false); goster("eskiKutu", false);
    if (!anahtar) { goster("anahtarKutu", true); return durum("Önce API anahtarını girin. Bir kez girmeniz yeterli."); }
    goster("anahtarKutu", false);
    if (!iletiOkunur()) return kutudanCalistir(anahtar);
    calisiyor = true; el("calistir").disabled = true;
    durum("Metin düzeltiliyor…");
    Office.context.mailbox.item.body.getTypeAsync(function (r) {
      if (r.status === "succeeded" && r.value !== Office.CoercionType.Html) return bitti("Bu ileti düz metin biçiminde. Metni Biçimlendir sekmesinden HTML'yi seçip yeniden deneyin.", "uyari");
      oku(function (is) {
        if (!is) return bitti("İleti okunamadı.", "hata");
        if (!is.metin) return bitti("Düzeltilecek metin bulunamadı. Metni yazın ya da seçip yeniden deneyin.", "uyari");
        if (is.metin.length > AZAMI) return bitti("Metin çok uzun. Bölüm bölüm seçerek deneyin.", "uyari");
        if (is.secim && (tabloVar(is.html) || resimVar(is.html))) return bitti("Seçimde tablo veya resim var, kaybolmasın diye dokunulmadı. Yalnızca yazıyı seçin.", "uyari");
        if (!is.secim && (resimVar(is.html) || yazilandaTablo(is.ayrik))) return bitti("İletide resim veya tablo var (imzadaki logo dahil). Düzeltilecek yazıyı fareyle seçip düğmeye yeniden basın.", "uyari");
        gonder(anahtar, is.metin, function (yeni) { yaz(is, yeni); });
      });
    });
  }

  function yazilandaTablo(a) {
    for (var i = 0; i < a.yazilan.length; i++) if (a.yazilan[i].nodeType === 1 && tabloVar(a.yazilan[i].outerHTML)) return true;
    return false;
  }

  function anahtarKaydet() {
    var k = el("anahtar").value.replace(/\s/g, "");
    if (!k) return;
    Office.context.roamingSettings.set("anahtar", k);
    Office.context.roamingSettings.saveAsync(function (r) {
      el("anahtar").value = "";
      if (r.status !== "succeeded") return durum("Anahtar kaydedilemedi.", "hata");
      calistir();
    });
  }

  Office.initialize = function () {
    el("calistir").onclick = calistir;
    el("kaydet").onclick = anahtarKaydet;
    el("degistir").onclick = function () { goster("anahtarKutu", el("anahtarKutu").style.display === "none"); return false; };
    calistir();
  };
})();
