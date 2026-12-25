import { HttpErrorResponse } from '@angular/common/http';
import { toApiError } from './api-error';

describe('toApiError', () => {
  const conflict = (body: object) =>
    toApiError(new HttpErrorResponse({ status: 409, error: body }));

  it('lee el código del ProblemDetails si viene', () => {
    const error = conflict({ title: 'Ya existe.', code: 'duplicate_email' });
    expect([error.message, error.code]).toEqual(['Ya existe.', 'duplicate_email']);
  });

  it('sin código queda sin definir', () => {
    expect(conflict({ title: 'Conflicto.' }).code).toBeUndefined();
  });
});
