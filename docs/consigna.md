# Proyecto Angular para la técnica: gestor de tickets

18 dic 2026 · @Danilo

## La idea: TicketDesk, un gestor de incidencias

Vas a armar TicketDesk: un cliente carga incidencias de un sistema, un técnico las toma, cambia el estado y comenta, y un admin ve todo. Es casi lo mismo que hace SBI todos los días (incidencias y mejoras en sistemas en mantenimiento), así que en la entrevista lo contás como algo pegado a su laburo.

Qué tiene que tener cuando esté terminado:

- Login con JWT y tres roles: Cliente, Técnico y Admin.
- Alta, edición, baja y detalle de tickets (título, descripción, prioridad, estado, sistema afectado, asignado a).
- Listado con filtros por estado, prioridad y texto, con paginación hecha en el servidor.
- Comentarios en cada ticket, con fecha y autor.
- Panel de admin con el ABM de usuarios y un tablero con la cantidad de tickets por estado.

Lo elegí porque toca todo lo que se pregunta en una técnica de Angular (rutas protegidas, formularios con validación, llamadas HTTP, estado) sin ser enorme. El back es el que ya manejás, así que la energía va a Angular. Ottimate también pedía Angular, así que te sirve para las dos.

## Stack y estructura de carpetas

Front en Angular 22 (la versión estable que muestra angular.dev hoy) y back en lo que ya usás en AlaskNet.

| Parte | Qué usás |
| --- | --- |
| Front | Angular 22 con standalone components, TypeScript, SCSS |
| Back | ASP.NET Core Web API con controllers, C# |
| Datos | Entity Framework Core sobre SQL Server |
| Auth | JWT (JwtBearer en el back, interceptor en el front) |
| Repo | Un solo repo en GitHub con dos carpetas: api y web |

Estructura sugerida (core = cosas que existen una sola vez en la app, shared = piezas reutilizables, features = una carpeta por pantalla o módulo de negocio):

```
ticketdesk/
  api/
    TicketDesk.Api/
      Controllers/      TicketsController, AuthController, UsersController
      Data/             AppDbContext, Migrations
      Entities/         Ticket, Comment, User
      Dtos/             lo que entra y sale de la API
      Services/         lógica de negocio
  web/
    src/app/
      core/
        auth/           auth.service.ts
        guards/         auth.guard.ts, role.guard.ts
        interceptors/   auth.interceptor.ts, error.interceptor.ts
      shared/           badge de estado, paginador, diálogo de confirmación
      features/
        auth/           login
        tickets/        ticket-list, ticket-detail, ticket-form, tickets.service.ts
        admin/          users, dashboard
      app.routes.ts
      app.config.ts
```

## Comandos para arrancar

Necesitás Node en versión LTS y el SDK de .NET que ya tenés. Primero el front:

```bash
node -v
npm install -g @angular/cli
ng version
ng new ticketdesk-web --style=scss --ssr=false
cd ticketdesk-web
ng serve -o
```

Para generar piezas usá siempre el CLI, así te arma el archivo, el template y el test:

```bash
ng generate component features/tickets/ticket-list
ng generate service features/tickets/tickets
ng generate guard core/guards/auth
ng generate interceptor core/interceptors/auth
```

Después el back:

```bash
dotnet new webapi -n TicketDesk.Api --use-controllers
cd TicketDesk.Api
dotnet add package Microsoft.EntityFrameworkCore.SqlServer
dotnet add package Microsoft.EntityFrameworkCore.Design
dotnet add package Microsoft.AspNetCore.Authentication.JwtBearer
dotnet tool install --global dotnet-ef
dotnet ef migrations add Inicial
dotnet ef database update
```

Lo que más falla al principio: el front corre en localhost:4200 y la API en otro puerto, así que el navegador bloquea las llamadas por CORS (regla del navegador que impide pedir datos a otro origen si el servidor no lo permite). Lo arreglás habilitando CORS para localhost:4200 en Program.cs, o con un proxy.conf.json en Angular.

## Plan por etapas

Son ocho etapas, de la 0 a la 7, y cada una termina con algo que anda. No pases a la siguiente hasta poder explicar en voz alta los conceptos de la que terminaste: eso es lo que te van a preguntar.

### Etapa 0: la API (lo que ya sabés)

**Objetivo:** entidades Ticket, Comment y User, el DbContext, la migración y un CRUD de tickets probado en Swagger.

**Puede fallar:** CORS (ver arriba) y devolver entidades con relaciones cíclicas en el JSON. Devolvé DTOs, no entidades.

### Etapa 1: esqueleto y componentes

**Objetivo:** proyecto creado, un layout con menú y la lista de tickets mostrando datos de prueba escritos a mano.

**Conceptos:**

- **Componente standalone:** una clase con @Component que junta template, estilos y lógica, y declara en `imports` lo que usa, sin NgModule.
- **Data binding:** interpolación `{{ }}` para mostrar, `[prop]` para pasar un valor a un atributo, `(evento)` para escuchar, `[(ngModel)]` para ida y vuelta.
- **Control flow:** `@if`, `@for` y `@switch` en el template. `@for` te obliga a poner `track`, que le dice a Angular cómo identificar cada fila.
- **input() y output():** cómo un componente padre le pasa datos al hijo y cómo el hijo le avisa algo al padre.

**Puede fallar:** usar un componente o pipe sin sumarlo a `imports` (el error dice que no conoce el elemento).

**Sí o sí:** la comunicación padre e hijo con input y output. Armá un TicketCard hijo que reciba el ticket y emita un evento al hacer clic.

### Etapa 2: servicios y HTTP

**Objetivo:** la lista trae los tickets reales de tu API.

**Conceptos:**

- **Servicio:** una clase con @Injectable donde va la lógica que no es de pantalla, como las llamadas a la API.
- **Inyección de dependencias (DI):** Angular crea las instancias y te las da cuando las pedís con `inject()` o en el constructor. Es la misma idea que en ASP.NET Core.
- **providedIn: ‘root’:** hay una sola instancia del servicio para toda la app (singleton).
- **HttpClient:** el cliente HTTP de Angular. Se habilita con `provideHttpClient()` en app.config.ts.
- **Observable:** un flujo de valores que llegan con el tiempo. No hace nada hasta que alguien se suscribe.
- **async pipe:** se suscribe desde el template y se desuscribe solo cuando el componente se destruye.

**Puede fallar:** llamar al servicio y no suscribirte, y entonces la request nunca sale. También suscribirte a mano y no desuscribirte, que deja suscripciones vivas (memory leak).

**Sí o sí:** Observable contra Promise, y por qué el HTTP no se ejecuta sin suscripción.

### Etapa 3: routing

**Objetivo:** rutas /tickets, /tickets/nuevo, /tickets/:id y /tickets/:id/editar, con un 404.

**Conceptos:**

- **Routes:** el arreglo en app.routes.ts que une cada URL con un componente.
- **router-outlet y routerLink:** dónde se dibuja la pantalla de la ruta activa y cómo se navega sin recargar.
- **Parámetros de ruta:** leer el `:id` con ActivatedRoute o recibirlo como input usando `withComponentInputBinding()`.
- **Lazy loading:** con `loadComponent` o `loadChildren` el código de una sección se descarga solo cuando entrás.

**Puede fallar:** poner la ruta comodín `**` antes que las otras, que entonces nunca matchean.

**Sí o sí:** qué es lazy loading y por qué achica la carga inicial.

### Etapa 4: formularios reactivos y filtros

**Objetivo:** alta y edición de tickets con validaciones, y filtros de la lista que buscan mientras escribís.

**Conceptos:**

- **Reactive forms:** el formulario se define en el TypeScript con FormGroup y FormControl, y el template solo se conecta.
- **Validators:** reglas como `required` o `maxLength`, y validadores propios.
- **valueChanges:** un Observable que emite cada vez que cambia un campo.
- **Operadores de RxJS:** `debounceTime` espera que dejes de tipear, `distinctUntilChanged` ignora valores repetidos y `switchMap` cancela la búsqueda anterior y lanza la nueva.

**Puede fallar:** mostrar errores antes de que el usuario toque el campo (usá `touched`), o usar `setValue` con un objeto incompleto (para eso está `patchValue`).

**Sí o sí:** template-driven contra reactive, y switchMap contra mergeMap. Angular 22 trae Signal Forms estables, pero los sistemas en mantenimiento como los de SBI usan reactive forms. Aprendé reactive bien y sabé que Signal Forms existe.

### Etapa 5: login, guards e interceptors

**Objetivo:** login contra tu API, el token se manda solo en cada request y cada rol ve solo lo suyo.

**Conceptos:**

- **JWT:** un token firmado que el back emite en el login y después valida en cada request.
- **Guard (CanActivateFn):** una función que decide si se puede entrar a una ruta, por ejemplo si hay sesión o si el rol es Admin.
- **Interceptor (HttpInterceptorFn):** una función que agarra cada request o respuesta HTTP; la usás para sumar el header Authorization y para mandar al login ante un 401.

**Puede fallar:** creer que el guard protege los datos. Solo esconde pantallas; el que protege es el back con `[Authorize(Roles = ...)]`.

**Sí o sí:** la diferencia entre guard e interceptor, y dónde guardás el token y qué riesgo tiene localStorage (un script inyectado lo puede leer).

### Etapa 6: signals y estado

**Objetivo:** pasar el estado de la lista (filtros, página, cargando) a signals y armar el tablero de admin con contadores por estado.

**Conceptos:**

- **signal():** un valor reactivo; cuando cambia, Angular actualiza solo lo que lo usa.
- **computed():** un valor que se calcula a partir de otros signals y se recalcula solo.
- **effect():** código que corre cuando cambian los signals que lee. Es para efectos secundarios, no para calcular valores.
- **toSignal():** convierte un Observable en signal, útil para resultados de HttpClient.
- **Change detection:** el mecanismo con el que Angular decide qué parte de la pantalla redibujar. `OnPush` y las apps sin zone.js (zoneless) lo hacen redibujar menos.

**Puede fallar:** usar effect para copiar un valor en otro signal; para eso está computed.

**Sí o sí:** cuándo usás signal y cuándo Observable. Regla corta: signals para estado que se muestra, Observables para eventos en el tiempo y HTTP con operadores.

### Etapa 7: cierre para mostrarlo

**Objetivo:** un par de tests con `ng test`, el build con `ng build`, y el repo en GitHub con README, capturas y cómo levantarlo. Sumalo al portfolio y al CV como proyecto propio.

**Sí o sí:** poder recorrer el código en 5 minutos y explicar por qué está armado así. En las técnicas suelen pedir eso.

## Preguntas de entrevista que vas a poder responder

Con el proyecto terminado, cada una de estas la contestás con un ejemplo de tu código, que es lo que más convence en una técnica.

| Pregunta | Etapa |
| --- | --- |
| ¿Qué diferencia hay entre Angular y AngularJS? (SBI lista AngularJS como deseable) | General |
| ¿Qué diferencia hay entre Angular y React? | General |
| ¿Qué es un componente standalone y qué cambió respecto de NgModule? | 1 |
| ¿Cómo se comunican un componente padre y uno hijo? | 1 |
| ¿Constructor o ngOnInit? ¿Qué lifecycle hooks conocés? | 1 y 2 |
| ¿Cómo funciona la inyección de dependencias? ¿Qué hace providedIn: ‘root’? | 2 |
| ¿Observable o Promise? | 2 |
| ¿Cómo evitás memory leaks con suscripciones? | 2 |
| ¿Qué es lazy loading y para qué sirve? | 3 |
| ¿Template-driven o reactive forms? | 4 |
| ¿switchMap, mergeMap o concatMap? | 4 |
| ¿Qué es un guard y qué es un interceptor? | 5 |
| ¿Dónde guardás el token y qué riesgos tiene? | 5 |
| ¿Qué son los signals? ¿Cuándo signal y cuándo Observable? | 6 |
| ¿Cómo funciona la change detection? ¿Qué hace OnPush? | 6 |
| ¿Qué es un pipe y cuándo hacés uno propio? | 1 y 4 |

Dos respuestas cortas para tener a mano. AngularJS es la versión 1, en JavaScript y sin soporte desde 2022; Angular (2 en adelante) es otro framework, en TypeScript y basado en componentes. Angular trae todo incluido (router, formularios, HTTP, DI) y te marca cómo hacer las cosas; React es una librería de interfaz y el resto lo elegís vos.

## Recursos oficiales

Arrancá por el tutorial oficial antes de la etapa 1; te lleva una tarde y te ordena todo lo de arriba.

- [Tutoriales de Angular](https://angular.dev/tutorials): el de introducción arma una app chica paso a paso en el navegador.
- [Documentación](https://angular.dev/docs): las guías de componentes, DI, routing, formularios, HTTP y signals, una por etapa.
- [Playground](https://angular.dev/playground): para probar un concepto suelto sin tocar tu proyecto.
- [Novedades de Angular v22](https://angular.dev/events/v22): Signal Forms estable, lo nuevo que te pueden mencionar.

Versión chequeada en angular.dev: v22.3.4.
