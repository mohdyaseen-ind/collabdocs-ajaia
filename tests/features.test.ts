import { describe, expect, it } from 'vitest';
import { isUuid, isValidEmail, sanitizeDocTitle } from '../src/lib/format';

describe('isUuid', () => {
  it('accepts valid lowercase, uppercase, and mixed-case UUIDs', () => {
    expect(isUuid('550e8400-e29b-41d4-a716-446655440000')).toBe(true);
    expect(isUuid('550E8400-E29B-41D4-A716-446655440000')).toBe(true);
    expect(isUuid('a1B2c3D4-e5F6-7890-aBcD-ef1234567890')).toBe(true);
  });

  it('rejects empty, malformed, and non-UUID inputs including SQL injection attempts', () => {
    expect(isUuid('')).toBe(false);
    expect(isUuid('not-a-uuid')).toBe(false);
    expect(isUuid('550e8400e29b41d4a716446655440000')).toBe(false);
    expect(isUuid('550e8400-e29b-41d4-a716-44665544000g')).toBe(false);
    expect(isUuid('550e8400-e29b-41d4-a716-44665544000')).toBe(false);
    expect(isUuid(' 550e8400-e29b-41d4-a716-446655440000 ')).toBe(false);
    expect(isUuid("550e8400-e29b-41d4-a716-446655440000' OR '1'='1")).toBe(false);
    expect(isUuid("'; DROP TABLE documents; --")).toBe(false);
  });
});

describe('sanitizeDocTitle', () => {
  it('trims, collapses whitespace, and falls back when empty', () => {
    expect(sanitizeDocTitle('  Q1   Product\n\tRoadmap  ')).toBe('Q1 Product Roadmap');
    expect(sanitizeDocTitle('   ')).toBe('Untitled Document');
    expect(sanitizeDocTitle('', { fallback: '' })).toBe('');
  });

  it('strips extension and normalizes separators when stripExtension is enabled', () => {
    expect(sanitizeDocTitle('my_project-notes.v2.docx', { stripExtension: true })).toBe(
      'my project notes.v2',
    );
    expect(sanitizeDocTitle('___---.md', { stripExtension: true })).toBe('Untitled Document');
  });

  it('clamps long titles to maxLength and trims trailing whitespace', () => {
    expect(sanitizeDocTitle('alpha beta gamma', { maxLength: 6 })).toBe('alpha');
    expect(sanitizeDocTitle('a'.repeat(150)).length).toBe(120);
  });
});

describe('isValidEmail', () => {
  it('accepts valid email addresses including surrounding whitespace and mixed case', () => {
    expect(isValidEmail('alice@ajaia.demo')).toBe(true);
    expect(isValidEmail('  Bob.Patel+work@Example.COM  ')).toBe(true);
  });

  it('rejects empty, incomplete, or whitespace-containing email addresses', () => {
    expect(isValidEmail('')).toBe(false);
    expect(isValidEmail('   ')).toBe(false);
    expect(isValidEmail('alice')).toBe(false);
    expect(isValidEmail('alice@')).toBe(false);
    expect(isValidEmail('@ajaia.demo')).toBe(false);
    expect(isValidEmail('alice@localhost')).toBe(false);
    expect(isValidEmail('alice patel@ajaia.demo')).toBe(false);
  });
});
