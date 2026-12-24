import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NOTIFICATION_PLACEHOLDERS,
  EVENT_DEFINITIONS,
} from '../utils/notificationSettingsStore.js';
import { renderNotificationTemplate } from '../utils/eventNotificationService.js';

test('NOTIFICATION_PLACEHOLDERS and EVENT_DEFINITIONS use [placeholder] syntax without {{}}', () => {
  for (const item of NOTIFICATION_PLACEHOLDERS) {
    assert.match(item.token, /^\[[a-zA-Z0-9_]+\]$/);
  }
  for (const def of EVENT_DEFINITIONS) {
    for (const item of def.extraPlaceholders || []) {
      assert.match(item.token, /^\[[a-zA-Z0-9_]+\]$/);
    }
    assert.doesNotMatch(def.defaultEmailSubject, /\{\{/);
    assert.doesNotMatch(def.defaultEmailHtmlBody, /\{\{/);
    assert.doesNotMatch(def.defaultWhatsappBody, /\{\{/);
  }
});

test('renderNotificationTemplate replaces [placeholder] tokens cleanly', () => {
  const rendered = renderNotificationTemplate(
    'Hello [name], your [companyName] login OTP is [otp] (valid for [expiresIn]). ([date])',
    {
      name: 'Rajesh',
      companyName: 'RI-Desk',
      otp: '482910',
      expiresIn: '10 minutes',
      date: '24 Dec 2026',
    }
  );
  assert.equal(
    rendered,
    'Hello Rajesh, your RI-Desk login OTP is 482910 (valid for 10 minutes). (24 Dec 2026)'
  );
});

test('renderNotificationTemplate remains compatible with legacy {{placeholder}} syntax and leaves unknown tokens intact', () => {
  const rendered = renderNotificationTemplate(
    'Hi {{name}} [Note]: code [otp] for [unknownToken]',
    { name: '<b>Sushant</b>', otp: '123456' },
    { htmlEscape: true }
  );
  assert.equal(
    rendered,
    'Hi &lt;b&gt;Sushant&lt;/b&gt; [Note]: code 123456 for [unknownToken]'
  );
});
