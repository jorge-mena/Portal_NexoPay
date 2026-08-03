import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';

const BASE_URL = 'http://localhost:3000';

export const api = axios.create({
  baseURL: BASE_URL,
  withCredentials: true, // ESENCIAL: Asegura que el navegador adjunte automáticamente cookies httpOnly
  headers: {
    'Content-Type': 'application/json',
  },
});

// Callback registrado por AuthContext para desloguear limpiamente al usuario sin recarga forzosa
let sessionRevokedCallback: (() => void) | null = null;

export const registerSessionRevokedHandler = (callback: () => void) => {
  sessionRevokedCallback = callback;
};

// Instancia secundaria sin interceptor para evitar ciclos infinitos durante el reintento de refresh
const rawAxios = axios.create({
  baseURL: BASE_URL,
  withCredentials: true,
});

/**
 * PATRÓN SINGLE-FLIGHT PARA ROTACIÓN DE REFRESH TOKENS 
 *
 * Explicación Arquitectónica:
 * El backend de NexoPay implementa rotación criptográfica de Refresh Tokens con detección activa de reuso.
 * Cada vez que se ejecuta POST /auth/refresh, el servidor invalida el refresh token utilizado y emite un nuevo par de cookies.
 * Si un refresh token ya rotado es presentado nuevamente, el backend asume un posible robo de sesión (replay attack),
 * incrementa el `tokenVersion` e invalida TODAS las sesiones activas del usuario en todos sus dispositivos.
 *
 * El problema de concurrencia:
 * Cuando una vista del Dashboard carga múltiples widgets, gráficos o tablas en paralelo al cargarse la pantalla,
 * si el accessToken acaba de expirar, varias peticiones HTTP recibirán un error 401 casi simultáneamente.
 * Si cada request intentara disparar su propio POST /auth/refresh de manera independiente:
 * 1. La primera petición rotaría con éxito el token y renovaría las cookies en la base de datos.
 * 2. La segunda petición (llevando en vuelo el token viejo de milisegundos atrás) sería interpretada como un ataque de reuso,
 *    provocando la revocación inmediata de la sesión completa de un usuario totalmente legítimo.
 *
 * Solución (Single-Flight Promise):
 * Mantenemos una única promesa global `refreshPromise`. Al ocurrir el primer 401, se dispara el refresh real y se guarda en esta variable.
 * Si llegan sucesivas respuestas 401 mientras el refresh está "en vuelo", las peticiones concurrentes NO disparan otra llamada;
 * en su lugar, se suspenden esperando la misma promesa (`await refreshPromise;`).
 * Al resolverse la rotación, todas las peticiones en cola se liberan a la vez y reintentan su solicitud original con el nuevo
 * juego de cookies httpOnly ya actualizado automáticamente por el navegador en el almacén de cookies.
 */
let refreshPromise: Promise<any> | null = null;

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as InternalAxiosRequestConfig & { _retry?: boolean };

    // Si recibimos un 401 y no es una solicitud de login o el propio intento de refresh
    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !originalRequest.url?.includes('/auth/login') &&
      !originalRequest.url?.includes('/auth/refresh')
    ) {
      originalRequest._retry = true;

      // Si no existe un refresh ya en vuelo, esta petición se encarga de iniciarlo para todo el lote concurrente
      if (!refreshPromise) {
        refreshPromise = rawAxios
          .post('/auth/refresh')
          .catch((refreshError) => {
            // Si el refresh real falla (expiración real, revocación externa por Token Versioning, o ataque),
            // disparamos el deslogueo limpio UNA ÚNICA VEZ y propagamos el rechazo a todas las esperas
            if (sessionRevokedCallback) {
              sessionRevokedCallback();
            }
            throw refreshError;
          })
          .finally(() => {
            // Liberamos la variable una vez que la rotación (o fallo) ha sido procesada
            refreshPromise = null;
          });
      }

      try {
        // Suspendemos esta petición y esperamos a que el refresh en curso concluya la rotación
        await refreshPromise;

        // Una vez rotados los tokens en el navegador, reintentamos de forma segura la petición original
        return api(originalRequest);
      } catch (refreshError) {
        // Si el refresh falló, todas las peticiones concurrentes suspensas fallan aquí ordenadamente
        return Promise.reject(refreshError);
      }
    }

    return Promise.reject(error);
  }
);
