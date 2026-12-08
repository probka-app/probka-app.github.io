// Renders one copy of every shared DS component into three places (page, card, surface-2), for the R2 regression test.
import { iconSvg, ICONS } from "/s/assets/ds/icons.js";
import { variantBar } from "/s/assets/ds/variant.js";
const T = n => `<span class="yv-label">Підпис</span>
<p class="yv-sub">Другорядний текст</p>
<div class="yv-row"><button class="yv-btn yv-btn--primary">Головна дія</button><button class="yv-btn">Друга дія</button><button class="yv-btn" disabled>Недоступно</button><button class="yv-btn yv-btn--icon" aria-label="Інформація">${iconSvg("info")}</button></div>
<label class="yv-field-label" for="in-${n}">Поле</label><input class="yv-input" id="in-${n}" placeholder="Підказка в полі">
<textarea class="yv-input" aria-label="Текст" placeholder="Довший текст"></textarea>
<select class="yv-select" aria-label="Вибір"><option>Варіант 1</option><option>Варіант 2</option></select>
<div class="yv-seg" role="radiogroup" aria-label="Режим"><input type="radio" name="seg-${n}" id="s1-${n}" checked><label for="s1-${n}">Simple</label><input type="radio" name="seg-${n}" id="s2-${n}"><label for="s2-${n}">Pro</label></div>
<div class="yv-scale">${[1,2,3,4,5].map(i => `<input type="radio" name="sc-${n}" id="sc${i}-${n}"><label for="sc${i}-${n}">${i}</label>`).join("")}</div>
<div class="yv-row"><span class="yv-status yv-status--ok">Готово</span><span class="yv-status yv-status--fail">Помилка</span><span class="yv-status yv-status--run">Виконується</span><span class="yv-status">Очікує</span></div>
<div class="yv-row"><button class="yv-chip">EN</button><a class="yv-link" href="#">Посилання</a></div>
<div class="yv-metrics"><div class="yv-metric"><b>2,8 МБ</b><span>розмір</span></div><div class="yv-metric"><b>15,9 с</b><span>час</span></div></div>
<p class="yv-note">Примітка</p>
<details class="yv-more"><summary>Технічні деталі</summary><table class="yv-table"><tr><th>Ключ</th><td>значення</td></tr></table><p class="yv-code">sha256 a664…</p></details>
<ul class="yv-list"><li><a href="#">файл.mp4</a> · 1,2 МБ</li><li>рядок</li></ul>
<p class="yv-err">Текст помилки</p><p class="yv-msg">Повідомлення</p>
<div class="yv-row">${Object.keys(ICONS).slice(0, 10).map(k => `<span style="color:var(--yv-text-2)">${iconSvg(k)}</span>`).join("")}</div>`;
for (const id of ["on-page", "on-card", "on-s2"]) document.getElementById(id).innerHTML = T(id);
const vb = variantBar(true); if (vb) document.body.append(vb);
