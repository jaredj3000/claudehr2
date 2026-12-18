// ==UserScript==
// @name         문자봇 - 인증문자 빼고 슬랙 전달
// @namespace    abt-jared
// @version      1.0
// @description  구글 메시지 웹에서 새로 온 문자 중 인증/광고 문자를 빼고 슬랙(문자봇)으로 전달. 평일 09:00~18:00만 전달.
// @match        https://messages.google.com/web/*
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @connect      hooks.slack.com
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  // ===== 설정 =====
  const START_HOUR = 9;          // 전달 시작 (포함)
  const END_HOUR = 18;           // 전달 종료 (미포함)
  const WEEKDAYS_ONLY = true;    // 주말엔 전달 안 함
  // 이 단어가 들어간 문자는 전달하지 않음
  const BLOCK_WORDS = [
    '인증', 'OTP', '확인번호', '승인번호', '보안코드', '일회용', 'verification', 'code:',
    '[Web발신]', '(광고)', '[광고]', '수신거부', '무료거부', '080'
  ];
  // 이름이 숫자로만 된 짧은 번호(1588-xxxx 같은 대표번호·발신전용) 제외
  const BLOCK_SHORT_NUMBER = true;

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

  // ===== 슬랙 전송 =====
  function send(text) {
    const hook = GM_getValue('webhook', '');
    if (!hook) return;
    GM_xmlhttpRequest({
      method: 'POST',
      url: hook,
      headers: { 'Content-Type': 'application/json' },
      data: JSON.stringify({ text })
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
    const s = (snippet || '').toLowerCase();
    if (BLOCK_WORDS.some(w => s.includes(w.toLowerCase()))) return true;
    if (/\b\d{4,6}\b/.test(snippet) && /번호|code|코드/i.test(snippet)) return true; // 숫자코드 문자
    const digits = (name || '').replace(/[\s\-+()]/g, '');
    if (BLOCK_SHORT_NUMBER && /^\d+$/.test(digits) && !/^01\d{8,9}$/.test(digits)) return true;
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
    scan();
    obs.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['data-e2e-is-unread'] });
  }
  start();
})();
