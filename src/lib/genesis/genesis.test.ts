import { describe, expect, it } from 'vitest';
import { errorMessage } from './client';

describe('errorMessage', () => {
  it('reads each shape Genesis uses', () => {
    expect(errorMessage({ detail: 'No stock' }, 409)).toBe('No stock');
    expect(errorMessage({ detail: [{ loc: ['body', 'city'], msg: 'is too short' }] }, 422)).toBe(
      'city is too short'
    );
    expect(
      errorMessage({ detail: { message: 'Fix these', problems: [{ message: 'Only 2 left' }] } }, 409)
    ).toBe('Fix these · Only 2 left');
    expect(errorMessage(null, 500)).toBe('Request failed (500)');
  });
});
