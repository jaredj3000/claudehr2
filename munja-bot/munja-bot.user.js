// ==UserScript==
// @name         문자봇 - 새 문자 슬랙 전달
// @namespace    abt-jared
// @version      1.7
// @updateURL    https://raw.githubusercontent.com/jaredj3000/claudehr2/main/munja-bot/munja-bot.user.js
// @downloadURL  https://raw.githubusercontent.com/jaredj3000/claudehr2/main/munja-bot/munja-bot.user.js
// @description  구글 메시지 웹에서 새로 온 문자를 슬랙(문자봇)으로 전달 (필터는 데이터 쌓은 뒤 추가). 평일 09:00~18:00만 전달.
// @match        https://messages.google.com/web/*
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @connect      hooks.slack.com
// @connect      raw.githubusercontent.com
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  // ===== 설정 =====
  let START_HOUR = 9;          // 전달 시작 (포함)
  let END_HOUR = 18;           // 전달 종료 (미포함)
  let WEEKDAYS_ONLY = true;    // 주말엔 전달 안 함
  // 이 단어가 들어간 문자는 전달하지 않음 (지금은 비워둠: 일단 다 받고 패턴 쌓은 뒤 추가)
  // 2026-12-18 자레드 요청: 리멤버 문자 제외
  // 리멤버 알림은 본문에 '리멤버'가 없고 rmbr.in 링크·02-556-4202 번호로 옴
  let BLOCK_WORDS = ['리멤버', 'rmbr.in', '02-556-4202'];
  // 단어 조합(모두 포함될 때만 제외)
  let BLOCK_ALL = [
    ['카페24', '본인확인'],   // 2026-12-18 카페24 본인확인 인증번호
    ['카페24', '인증번호']
  ];

  // ===== 원격 규칙 (rules.json, 10분마다 갱신 → 스크립트 업데이트 없이 패턴 반영) =====
  const RULES_URL = 'https://raw.githubusercontent.com/jaredj3000/claudehr2/main/munja-bot/rules.json';
  function applyRules(r) {
    if (!r || typeof r !== 'object') return;
    if (Array.isArray(r.block_words)) BLOCK_WORDS = r.block_words;
    if (Array.isArray(r.block_all)) BLOCK_ALL = r.block_all;
    if (Number.isInteger(r.start_hour)) START_HOUR = r.start_hour;
    if (Number.isInteger(r.end_hour)) END_HOUR = r.end_hour;
    if (typeof r.weekdays_only === 'boolean') WEEKDAYS_ONLY = r.weekdays_only;
    mark('rules', (r.updated || '?') + ' / ' + BLOCK_WORDS.length + '+' + BLOCK_ALL.length);
  }
  function loadRules() {
    GM_xmlhttpRequest({
      method: 'GET', url: RULES_URL + '?t=' + Date.now(),
      onload: res => { try { const r = JSON.parse(res.responseText); GM_setValue('rules', r); applyRules(r); } catch (e) {} }
    });
  }

  // ===== 초기 설정 (처음 한 번만 물어봄) =====
  function setup(force) {
    let hook = GM_getValue('webhook', '');
    if (force || !hook) {
      const v = prompt('[문자봇] 슬랙 Webhook URL을 붙여넣어 주세요', hook || '');
      if (v && v.startsWith('https://hooks.slack.com/')) GM_setValue('webhook', v.trim());
    }
    let label = GM_getValue('label', '');
    if (force || !label) {
      const v = prompt('[문자봇] 이 창의 폰 이름 (예: 업무폰, 개인폰)', label || '');
      if (v) GM_setValue('label', v.trim());
    }
  }
  GM_registerMenuCommand('문자봇 설정 (웹훅/폰 이름)', () => setup(true));
  GM_registerMenuCommand('문자봇 테스트 메시지 보내기', () =>
    send('✅ 문자봇 연결 테스트입니다.'));
  // 원격 점검용: 페이지에서 document.dispatchEvent(new Event('munjabot-test')) 하면 테스트 메시지 전송
  document.addEventListener('munjabot-test', () =>
    send(`✅ 문자봇 연결 테스트 (${GM_getValue('label', '폰')})`));

  // 원격 설정: document.dispatchEvent(new CustomEvent('munjabot-setlabel', {detail:'인사폰'}))
  document.addEventListener('munjabot-setlabel', e => {
    const v = (e && e.detail ? String(e.detail) : '').trim();
    if (v && v.length <= 20) { GM_setValue('label', v); mark('label', v); }
  });

  // 웹훅 교체: document.dispatchEvent(new Event('munjabot-reset-webhook')) → 주소 입력창 다시 띄움
  document.addEventListener('munjabot-reset-webhook', () => {
    const v = prompt('[문자봇] 새 슬랙 Webhook URL을 붙여넣어 주세요 (#문자봇 채널용)', '');
    if (v && v.trim().startsWith('https://hooks.slack.com/')) { GM_setValue('webhook', v.trim()); mark('hook', 'yes-' + new Date().toLocaleTimeString()); }
  });

  // ===== 상태 표시 (원격 점검용, 웹훅 주소는 남기지 않음) =====
  function mark(k, v) { try { document.documentElement.setAttribute('data-munjabot-' + k, v); } catch (e) {} }
  mark('version', '1.7');
  mark('hook', GM_getValue('webhook', '') ? 'yes' : 'no');
  mark('label', GM_getValue('label', ''));

  // ===== 슬랙 전송 =====
  function send(text) {
    const hook = GM_getValue('webhook', '');
    if (!hook) { mark('last', 'no-webhook ' + new Date().toLocaleTimeString()); return; }
    GM_xmlhttpRequest({
      method: 'POST',
      url: hook,
      headers: { 'Content-Type': 'application/json' },
      data: JSON.stringify({ text }),
      onload: r => mark('last', r.status + ' ' + new Date().toLocaleTimeString()),
      onerror: () => mark('last', 'error ' + new Date().toLocaleTimeString())
    });
  }

  // ===== 필터 =====
  function inWorkHours(d = new Date()) {
    const day = d.getDay();
    if (WEEKDAYS_ONLY && (day === 0 || day === 6)) return false;
    const h = d.getHours();
    return h >= START_HOUR && h < END_HOUR;
  }
  function isBlocked(name, snippet) {
    const s = ((name || '') + ' ' + (snippet || '')).toLowerCase();
    if (BLOCK_WORDS.length && BLOCK_WORDS.some(w => s.includes(w.toLowerCase()))) return true;
    if (BLOCK_ALL.some(ws => ws.every(w => s.includes(w.toLowerCase())))) return true;
    return false;
  }

  // ===== 새 문자 감지 =====
  const seen = new Map();   // 대화ID -> 마지막 미리보기
  let ready = false;

  function readItems() {
    return [...document.querySelectorAll('mws-conversation-list-item a.list-item')].map(a => {
      const m = (a.getAttribute('href') || '').match(/conversations\/([^/?#]+)/);
      return {
        id: m ? m[1] : null,
        name: (a.querySelector('.conversation-name') || {}).textContent?.trim() || '',
        snippet: (a.querySelector('mws-conversation-snippet') || {}).textContent?.trim() || '',
        unread: a.getAttribute('data-e2e-is-unread') === 'true'
      };
    }).filter(x => x.id);
  }

  function scan() {
    const items = readItems();
    if (!items.length) return;
    for (const it of items) {
      const prev = seen.get(it.id);
      seen.set(it.id, it.snippet);
      if (!ready) continue;                       // 처음 켤 때 있던 문자는 무시
      if (prev === it.snippet) continue;          // 변화 없음
      if (!it.unread) continue;                   // 내가 보낸 문자·읽은 문자 제외
      if (!inWorkHours()) continue;
      if (isBlocked(it.name, it.snippet)) continue;
      const label = GM_getValue('label', '폰');
      send(`📱 *${label}* | *${it.name}*\n${it.snippet}`);
    }
    ready = true;
  }

  let timer = null;
  const obs = new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(scan, 800);
  });

  function start() {
    if (!document.querySelector('mws-conversation-list-item')) return setTimeout(start, 2000);
    setup(false);
    mark('hook', GM_getValue('webhook', '') ? 'yes' : 'no');
    mark('label', GM_getValue('label', ''));
    mark('running', 'yes');
    applyRules(GM_getValue('rules', null));
    loadRules();
    setInterval(loadRules, 10 * 60 * 1000);
    scan();
    obs.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['data-e2e-is-unread'] });
  }
  start();
})();
