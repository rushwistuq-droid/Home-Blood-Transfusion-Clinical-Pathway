/* 関連書類ページ：リンク一覧と、入力して印刷する機能
 * 入力内容は画面の中だけで使い、保存・送信はしません（医療機関名だけ端末に覚えます）。
 * 書式の本文は docs/supplies.md・docs/consent.md と同じ内容です。変えるときは両方そろえてください。
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var KEY_FACILITY = 'htx.facility';
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  // ---------- 入力値 ----------
  function vals() {
    return {
      name: $('f-name').value.trim(), id: $('f-id').value.trim(), date: $('f-date').value,
      preparer: $('f-preparer').value.trim(), checker: $('f-checker').value.trim(),
      facility: $('f-facility').value.trim(), doctor: $('f-doctor').value.trim(), explain: $('f-explain').value
    };
  }
  function ymdJa(iso) { if (!iso) return ''; var p = iso.split('-'); return p[0] + '年' + (+p[1]) + '月' + (+p[2]) + '日'; }
  // 入力があれば値、無ければ手書き用の下線
  function fill(v, wide) { return '<span class="blank"' + (wide ? ' style="min-width:' + wide + 'em"' : '') + '>' + (v ? esc(v) : '&nbsp;') + '</span>'; }
  function dateFill(iso) { return iso ? '<span class="blank">' + ymdJa(iso) + '</span>' : '<span class="blank" style="min-width:10em">　　年　　月　　日</span>'; }

  // 各ページの先頭に患者IDを出す（表の thead は、改ページごとに繰り返し印刷される）
  function wrap(title, v, body) {
    var pid = '<div class="pid">患者名：' + fill(v.name, 9) + '　患者ID：' + fill(v.id, 7) + '　輸血日：' + dateFill(v.date) + '</div>';
    return '<div class="sheet"><table class="layout"><thead><tr><td>' + pid + '</td></tr></thead><tbody><tr><td>' +
      '<h1>' + title + '</h1>' + body + '</td></tr></tbody></table></div>';
  }

  // ---------- 物品チェックリスト ----------
  var SUPPLIES = [
    ['穿刺・輸液', '輸血セット（ろ過装置付き）', '1本'], ['穿刺・輸液', '留置針', '1本'], ['穿刺・輸液', '消毒用品', '1式'],
    ['穿刺・輸液', '駆血帯', '1本'], ['穿刺・輸液', '手袋', '数組'], ['穿刺・輸液', '点滴スタンド（またはS字フック）', '1式'],
    ['穿刺・輸液', '固定具（テープ等）', '1式'], ['穿刺・輸液', '生理食塩液（有害事象時に体に近い位置から開始する用）', '1本'],
    ['輸血', '赤血球製剤（日赤に発注した単位数。照射赤血球液-LR）', '発注数'],
    ['製剤搬送', '保冷輸送容器', '1個'], ['製剤搬送', '保冷剤', '院内で決める'], ['製剤搬送', '最低最高温度計（2〜6℃の記録用）', '1個'],
    ['製剤搬送', '血液専用保冷庫（院内にある場合のみ。家庭用冷蔵庫は不可）', '院内で決める'],
    ['観察・測定', '体温計', '1本'], ['観察・測定', '血圧計', '1台'], ['観察・測定', 'パルスオキシメーター（SpO2）', '1台'],
    ['観察・測定', '時計（開始・終了時刻の記録用）', '1個'],
    ['救急対応', '救急セット（薬剤・酸素などの内容は院長が決める）', '1式'], ['救急対応', '緊急連絡先カード（24時間つながる連絡先）', '1枚'],
    ['記録・書類', '同意書（原本。スキャンしてモバカルへ）', '1部'], ['記録・書類', '同意書の写し（患者に渡す用）', '1部'],
    ['記録・書類', '検査結果（照合用：血液型・不規則抗体・交差適合試験）', '1部'],
    ['記録・書類', '記録用紙（製剤番号・開始終了時刻・バイタル・副作用の有無・温度記録）', '1部'], ['記録・書類', '輸血手帳', '1冊'],
    ['記録・書類', '訪問看護への指示書（観察項目・中止基準・連絡先を明記）', '1部'], ['記録・書類', 'パンフレット（輸血中・輸血後の注意）', '1部'],
    ['感染対策・廃棄', '使用済みバッグ持ち帰り用の袋', '1枚'], ['感染対策・廃棄', '針捨て容器（感染性廃棄物用）', '1個'],
    ['感染対策・廃棄', '保管検体の容器（血清・血漿約2mL。-20℃以下で保管）', '院内で決める']
  ];
  function suppliesHtml(v) {
    var rows = SUPPLIES.map(function (r) {
      return '<tr><td>' + r[0] + '</td><td>' + r[1] + '</td><td>' + r[2] + '</td><td class="box"></td><td class="box"></td></tr>';
    }).join('');
    return wrap('在宅赤血球輸血 物品チェックリスト', v,
      '<p>準備者：' + fill(v.preparer, 8) + '　確認者：' + fill(v.checker, 8) + '</p>' +
      '<p class="draft">数量は目安です。持ち出し：準備して訪問に持っていったら ✓。返却・補充：戻ったら、または補充したら ✓。救急薬の内容は院長が決めます。</p>' +
      '<table><thead><tr><th>区分</th><th>物品名</th><th>数量（目安）</th><th class="box">持ち出し ✓</th><th class="box">返却・補充 ✓</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<ul class="draft"><li>使用済みバッグは約1週間の冷蔵保存が望ましいとされています。保管場所は院内で決めてください。</li>' +
      '<li>製剤は2〜6℃を保ちます。保冷できない場合の運用は院内で確認してください。</li></ul>' +
      '<p class="draft">院内確認前の案</p>');
  }

  // ---------- 説明書・同意書 ----------
  function consentHtml(v) {
    var b = '';
    b += '<p class="draft">案です。院内で承認される前に使わないでください。【院長確認】の欄は、医師が決めて書き換えます。</p>';
    b += '<h2>在宅輸血についての説明書</h2>';
    b += '<p>医療機関名：' + fill(v.facility, 14) + '　説明した医師：' + fill(v.doctor, 8) + '　説明日：' + dateFill(v.explain) + '</p>';
    b += '<p>患者さんのお名前：' + fill(v.name, 9) + '　（病名：' + fill('', 9) + '）</p>';
    b += '<h2>1. 輸血が必要な理由</h2><p>血液中の赤血球（酸素を運ぶ成分）が減り、貧血が強くなっています。息切れ、だるさなどを和らげるために、赤血球の輸血をおすすめします。</p>' +
      '<ul><li>現在のヘモグロビン値：' + fill('', 3) + ' g/dL　輸血で目指すこと：' + fill('', 12) + '</li><li>輸血をしない場合：貧血の症状が続いたり、強くなったりすることがあります。</li></ul>';
    b += '<h2>2. 輸血する製剤の種類と量</h2><ul><li>種類：赤血球液（日本赤十字社の血液製剤。白血球を減らし、放射線を当てたもの）</li><li>量：1回に ' + fill('', 3) + ' 単位（【院長確認】単位数の上限）</li><li>時間：約 ' + fill('', 3) + ' 時間</li></ul>';
    b += '<h2>3. 輸血のリスク（副作用）</h2><p>輸血は注意して行いますが、次のような副作用が起こることがあります。</p><table><thead><tr><th>種類</th><th>内容</th></tr></thead><tbody>' +
      '<tr><td>発熱、寒気</td><td>【院長確認：頻度の書き方】</td></tr><tr><td>じんま疹、かゆみ、強いアレルギー</td><td>輸血中や輸血後に出ることがあります</td></tr>' +
      '<tr><td>息苦しさ（肺に水がたまる、心臓に負担がかかる）</td><td>まれですが重くなることがあります</td></tr>' +
      '<tr><td>血液型の不適合による溶血</td><td>まれですが重くなることがあります。確認を2人で行って防ぎます</td></tr>' +
      '<tr><td>細菌の混入による感染</td><td>まれですが重くなることがあります</td></tr>' +
      '<tr><td>数日〜数か月後に出る副作用</td><td>新しい抗体ができる、肝臓の数値の異常、ウイルス感染 など</td></tr></tbody></table>' +
      '<ul><li>ウイルス（B型・C型肝炎、HIVなど）の感染の可能性があります。【院長確認：頻度の書き方】</li><li>輸血の前後に感染症の検査をします。または、血液の一部を保管します。（→ 8）</li></ul>';
    b += '<h2>4. 万一の健康被害の救済制度</h2><p>輸血で病気や障害が生じたときは、次の制度で給付を受けられることがあります。給付には、制度ごとに条件があります。</p><ul><li>医薬品副作用被害救済制度（独立行政法人 医薬品医療機器総合機構）</li><li>生物由来製品感染等被害救済制度（同上）</li><li>手続きは、担当医または相談窓口へ。窓口：' + fill('', 14) + '（【院長確認】）</li></ul>';
    b += '<h2>5. 自宅で輸血を行う理由</h2><p>病院へ通うことが難しいため、病状が安定していることを確認したうえで、<b>ご自宅で</b>輸血を行います。</p><ul><li>病院で輸血を受け、重い副作用がなかったことを確認済みです。（　はい　）</li><li>自宅での輸血は、病院より設備が少なく、重い副作用が出たときの対応に時間がかかることがあります。</li></ul>';
    b += '<h2>6. 在宅輸血のリスク</h2><ul><li>輸血の開始から約10分は医師がそばで観察し、その後は訪問看護師が引き継ぎます。開始から<b>少なくとも約1時間</b>は、医療者がそばで観察します。【院長確認：当院の運用に合わせて書き換え】</li><li>重い副作用が出たときは、輸血を止め、点滴などの処置をします。必要なら救急車で病院へ移ります。</li><li>帰宅後や翌日にも、副作用が出ることがあります。</li></ul>';
    b += '<h2>7. 付き添う人（付添人）が必要です</h2><p>輸血の間と、医療者が帰った後も、<b>成人の方に付き添っていただきます</b>。できれば輸血の<b>翌日まで</b>ご自宅にいてください。</p><ul><li>付添人の役割：患者さんの様子（熱、息苦しさ、じんま疹、尿の色など）を見守る。</li><li>異常があったときの対応：<b>すぐに</b>当院または訪問看護へ電話する。（連絡先は下の欄）</li><li>針を抜くのは、医師か看護師です。付添人は抜かないでください。</li></ul>';
    b += '<h2>8. 感染症の検査と、血液の保管</h2><ul><li>輸血の前に、感染症の検査をします。または、輸血前の血液（血清）約2mLを、-20℃以下で保管します。</li><li>保管期間は2年が目安です。輸血後（約3か月後）にも検査や保管を行うことがあります。</li><li>保管した血液は、感染症などが疑われたときの原因調べ（遡及調査）に使います。それ以外の目的では使いません。【院長確認：研究使用の有無】</li></ul>';
    b += '<h2>9. 記録の保管</h2><p>輸血した製剤の番号や日時、検査結果、副作用の有無を<b>20年間</b>保管します。薬に問題が見つかったときの調査（遡及調査）のために使うことがあります。</p>';
    b += '<h2>10. 同意しなくてもよい・あとで取り消せます</h2><ul><li>同意するかどうかは、自由です。同意しなくても、不利益はありません。</li><li><b>一度同意した後でも、いつでも取り消せます。</b>輸血の途中でも、取り消せます。</li><li>自己血輸血など、ほかの選択肢についても質問できます。</li></ul>';
    b += '<h2>11. 数時間〜数日後に起こりうる副作用と連絡方法</h2><p>次のような症状があれば、<b>時間に関係なくすぐに</b>電話してください。</p><ul><li>熱、寒気　・息苦しさ、咳　・体のぶつぶつ（じんま疹）、かゆみ</li><li>吐き気　・胸、おなか、腰や背中の痛み　・動悸　・赤茶色の尿</li></ul>' +
      '<table><thead><tr><th>連絡先</th><th>電話番号（24時間）</th></tr></thead><tbody><tr><td>当院</td><td>&nbsp;</td></tr><tr><td>訪問看護ステーション</td><td>&nbsp;</td></tr></tbody></table>';
    b += '<h2 style="break-before:page">同意書</h2><p>私は、上記の説明を、書面と口頭で受け、理解しました。質問する機会がありました。その上で、<b>ご自宅での赤血球輸血</b>を受けることに、次のとおり同意します。</p>';
    b += '<h3>同意の有効範囲（いずれかに✓）【院長確認】</h3><ul style="list-style:none;padding:0"><li>☐ 今回の輸血1回のみ</li><li>☐ 今回から、一連の輸血（同じ病状に対する、今後の在宅赤血球輸血）。<b>有効期間：</b>　　年　　月　　日まで（または　　か月）</li><li>☐ その他：' + fill('', 14) + '</li></ul><p class="draft">※ 範囲を超えるとき、病状や説明内容が大きく変わったときは、あらためて説明し、同意書を取り直します。</p>';
    b += '<h3>付添人</h3><p>付添人のお名前：' + fill('', 9) + '　続柄：' + fill('', 4) + '　電話：' + fill('', 9) + '</p><p>☐ 付添人として、輸血中と、輸血後も（できれば翌日まで）付き添うことを引き受けます。</p>';
    var D = '　　年　　月　　日';
    b += '<h3>署名</h3><table class="sign"><thead><tr><th></th><th>署名（自署）</th><th>日付</th></tr></thead><tbody>' +
      '<tr><td>患者さん</td><td></td><td>' + D + '</td></tr><tr><td>代諾者（患者さんが署名できない場合）続柄：</td><td></td><td>' + D + '</td></tr>' +
      '<tr><td>付添人</td><td></td><td>' + D + '</td></tr><tr><td>説明した医師</td><td>' + esc(v.doctor) + '</td><td>' + D + '</td></tr><tr><td>同席者（看護師など）</td><td></td><td>' + D + '</td></tr></tbody></table>';
    b += '<h3>同意の取り消し</h3><p>同意を取り消すときは、下に署名してください。</p><p>取り消し日：' + D + '　署名：' + fill('', 14) + '</p><p class="draft">（原本は診療録に保管し、写しを患者さんにお渡しします。）</p>';
    return wrap('在宅輸血（赤血球）についての説明書と同意書（案）', v, b);
  }

  var TEMPLATES = { supplies: suppliesHtml, consent: consentHtml };

  // ---------- 画面 ----------
  function selected() { return document.querySelector('input[name=tpl]:checked').value; }
  function render() {
    var html = TEMPLATES[selected()](vals());
    $('preview').innerHTML = html;
    $('print-area').innerHTML = html;
  }
  function renderLinks() {
    var host = $('doc-list');
    window.DOC_LINKS.forEach(function (g) {
      var h = document.createElement('h3'); h.textContent = g.group; host.appendChild(h);
      g.items.forEach(function (it) {
        var row = document.createElement('div'); row.className = 'doc-row';
        var t = document.createElement('div'); t.className = 't';
        t.innerHTML = '<b>' + esc(it.title) + '</b><span>' + esc(it.desc || '') + '</span>';
        row.appendChild(t);
        if (it.url) {
          var a = document.createElement('a'); a.className = 'dl'; a.href = it.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = '開く・ダウンロード';
          row.appendChild(a);
        } else {
          var u = document.createElement('span'); u.className = 'unset'; u.textContent = 'リンク未設定'; row.appendChild(u);
        }
        if (it.print) {
          var b = document.createElement('button'); b.type = 'button'; b.textContent = '入力して印刷';
          b.addEventListener('click', function () {
            document.querySelector('input[name=tpl][value=' + it.print + ']').checked = true; render();
            $('fill-card').scrollIntoView({ behavior: 'smooth' });
          });
          row.appendChild(b);
        }
        host.appendChild(row);
      });
    });
  }

  function init() {
    try { $('f-facility').value = localStorage.getItem(KEY_FACILITY) || ''; } catch (e) {}
    renderLinks();
    ['f-name', 'f-id', 'f-date', 'f-preparer', 'f-checker', 'f-facility', 'f-doctor', 'f-explain'].forEach(function (id) {
      $(id).addEventListener('input', render);
    });
    $('f-facility').addEventListener('change', function () { try { localStorage.setItem(KEY_FACILITY, this.value); } catch (e) {} });
    Array.prototype.forEach.call(document.querySelectorAll('input[name=tpl]'), function (r) { r.addEventListener('change', render); });
    $('btn-print-doc').addEventListener('click', function () { render(); window.print(); });
    window.addEventListener('beforeprint', render);
    render();
  }
  init();
})();
