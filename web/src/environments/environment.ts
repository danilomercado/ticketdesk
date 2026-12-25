// Producción. En desarrollo angular.json lo reemplaza por environment.development.ts.
export const environment = {
  /** Vacío: ni las cuentas de prueba ni sus textos entran en el bundle. */
  demo: { title: '', accounts: [] as { label: string; email: string }[] },
};
