import { HttpInterceptorFn, HttpErrorResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, switchMap, throwError, from, BehaviorSubject, filter, take } from 'rxjs';
import { AuthService } from '../services/auth.service';

/**
 * Phase 3 — attaches JWT; on 401 tries refresh once; on failure logs out → login.
 * Uses BehaviorSubject queue to prevent parallel refresh token collisions.
 * Does not attach token to refresh endpoint to avoid loops.
 */
let isRefreshing = false;
const refreshTokenSubject = new BehaviorSubject<string | null>(null);

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);

  const isRefresh = req.url.includes('/auth/refresh');
  const isExternal = /^https?:\/\//i.test(req.url) && !req.url.includes('localhost:5245') && !req.url.includes('/api/');
  const token = auth.getAccessToken();

  let authReq = req;
  if (token && !isRefresh && !isExternal) {
    authReq = req.clone({
      setHeaders: { Authorization: `Bearer ${token}` }
    });
  }

  return next(authReq).pipe(
    catchError((error: HttpErrorResponse) => {
      if (error.status === 401 && !isRefresh && auth.getRefreshToken()) {
        if (!isRefreshing) {
          isRefreshing = true;
          refreshTokenSubject.next(null);

          return auth.refreshToken().pipe(
            switchMap(res => {
              isRefreshing = false;
              if (res.success && res.data?.accessToken) {
                refreshTokenSubject.next(res.data.accessToken);
                const retryReq = req.clone({
                  setHeaders: { Authorization: `Bearer ${res.data.accessToken}` }
                });
                return next(retryReq);
              }
              return from(auth.logout()).pipe(
                switchMap(() => throwError(() => error))
              );
            }),
            catchError(err => {
              isRefreshing = false;
              refreshTokenSubject.next(null);
              return from(auth.logout()).pipe(switchMap(() => throwError(() => err)));
            })
          );
        } else {
          // Another request is already refreshing the token. Wait for it to complete.
          return refreshTokenSubject.pipe(
            filter((newToken): newToken is string => newToken !== null),
            take(1),
            switchMap(newToken => {
              const retryReq = req.clone({
                setHeaders: { Authorization: `Bearer ${newToken}` }
              });
              return next(retryReq);
            })
          );
        }
      }
      return throwError(() => error);
    })
  );
};
