import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkMobile, normalizeMobile, checkName, checkPincode, checkRera, checkInt, checkFile, validatePostStep } from '../src/assets/js/lib/validate.js';

test('Indian mobile numbers in common formats are accepted', () => {
  for (const n of ['9876543210', '+91 98765 43210', '098765 43210', '919876543210', '98765-43210']) {
    assert.equal(checkMobile(n), '', n);
    assert.equal(normalizeMobile(n), '9876543210', n);
  }
});

test('invalid mobile numbers are rejected', () => {
  for (const n of ['', '12345', '5876543210', '98765432100', 'abcdefghij']) assert.notEqual(checkMobile(n), '', n);
});

test('names allow Hindi and English, not digits or symbols', () => {
  assert.equal(checkName('Rahul Srivastava'), '');
  assert.equal(checkName('राहुल श्रीवास्तव'), '');
  assert.equal(checkName("D'Souza-Khan"), '');
  assert.notEqual(checkName('R'), '');
  assert.notEqual(checkName('<script>'), '');
  assert.notEqual(checkName('Agent 007'), '');
});

test('PIN codes must be 6 digits and in the Lucknow area', () => {
  assert.equal(checkPincode('226010'), '');
  assert.notEqual(checkPincode('110001'), '');
  assert.notEqual(checkPincode('22601'), '');
});

test('RERA numbers must look like UP RERA numbers', () => {
  assert.equal(checkRera('UPRERAAGT12345'), '');
  assert.equal(checkRera('uprera agt 12345'.replace(/\s/g, '')), '');
  assert.notEqual(checkRera('AGT12345'), '');
  assert.notEqual(checkRera(''), '');
});

test('numbers accept commas and reject out-of-range values', () => {
  assert.equal(checkInt('18,000', { min: 1000, max: 1e6, label: 'price' }), '');
  assert.notEqual(checkInt('12.5', { min: 1, max: 10, label: 'bedrooms' }), '');
  assert.notEqual(checkInt('0', { min: 1, max: 10, label: 'bedrooms' }), '');
});

test('documents: type and size are enforced', () => {
  assert.equal(checkFile({ type: 'application/pdf', size: 1000 }), '');
  assert.notEqual(checkFile({ type: 'application/x-msdownload', size: 1000 }), '');
  assert.notEqual(checkFile({ type: 'image/png', size: 20 * 1024 * 1024 }), '');
  assert.notEqual(checkFile(null), '');
  assert.equal(checkFile(null, { required: false }), '');
});

test('post form: agents need a RERA number, owners do not', () => {
  const base = { name: 'Asha Verma', mobile: '9876543210' };
  assert.deepEqual(validatePostStep('you', { ...base, role: 'owner' }), {});
  assert.ok(validatePostStep('you', { ...base, role: 'agent', rera: '' }).rera);
});

test('post form: rent and sale prices have sensible ranges', () => {
  const p = { mode: 'rent', type: 'flat', locality: 'Aliganj', address: 'B-12 Sector K', pincode: '226024', bhk: '2', size: '900', price: '15000' };
  assert.deepEqual(validatePostStep('property', p), {});
  assert.ok(validatePostStep('property', { ...p, price: '500' }).price);
  assert.ok(validatePostStep('property', { ...p, mode: 'sale', price: '15000' }).price);
});

test('post form: both consents are required', () => {
  assert.equal(Object.keys(validatePostStep('consent', {})).length, 2);
  assert.deepEqual(validatePostStep('consent', { consentTrue: true, consentData: true }), {});
});
