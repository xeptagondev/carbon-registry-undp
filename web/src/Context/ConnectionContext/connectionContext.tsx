import React, {
  createContext,
  FC,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import axios, { AxiosRequestConfig, AxiosResponse } from "axios";
import jwt_decode from "jwt-decode";
import {
  ConnectionProps,
  ConnectionContextProviderProps,
  Methods,
} from "../../Definitions/Definitions/connectionContext.definitions";
import { API_PATHS } from "../../Config/apiConfig";

const ConnectionContext = createContext<{
  connection?: ConnectionProps;
}>({});

const clearLocalStorageData = () => {
  localStorage.setItem("token", "");
  localStorage.setItem("refresh_token", "");
  localStorage.removeItem("userRole");
  localStorage.removeItem("userId");
  localStorage.removeItem("companyId");
  localStorage.removeItem("companyRole");
};

export const ConnectionContextProvider: FC<ConnectionContextProviderProps> = (
  props: ConnectionContextProviderProps
) => {
  // Read from storage on load, so a page reload keeps the session and its refresh token.
  const [token, setToken] = useState<string | undefined>(
    () => localStorage.getItem("token") || undefined
  );
  const [refreshToken, setRefreshToken] = useState<string | undefined>(
    () => localStorage.getItem("refresh_token") || undefined
  );
  const { serverURL, t, statServerUrl, children } = props;

  // Refs, so a timer or a request in flight sees the current session, not the one it
  // captured when it was created. After sign-out the ref is empty and nothing refreshes.
  const refreshTokenRef = useRef<string | undefined>(refreshToken);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const refreshInFlightRef = useRef<Promise<string | undefined>>();

  useEffect(() => {
    const timer = setInterval(async () => {
      const newToken: any = await localStorage.getItem("token");
      if (token !== newToken) {
        setToken(newToken);
      }
    }, 3000);
    if (token) {
      clearTimeout(timer);
    }
    return () => {
      clearTimeout(timer);
    };
  }, [token]);

  // Ends the session: both tokens, the refresh timer and the stored user data.
  const clearSession = useCallback(() => {
    clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = undefined;
    refreshTokenRef.current = undefined;
    setToken(undefined);
    setRefreshToken(undefined);
    clearLocalStorageData();
  }, []);

  // Gets a new access token with the refresh token. Concurrent callers share one request.
  // Resolves to undefined, with the session cleared, when the refresh fails.
  const refreshAccessToken = useCallback((): Promise<string | undefined> => {
    if (refreshInFlightRef.current) return refreshInFlightRef.current;

    const current = refreshTokenRef.current;
    const request = (async () => {
      if (!current) {
        clearSession();
        return undefined;
      }
      try {
        // Plain axios, not send(): a failed refresh must not trigger another refresh.
        const response = await axios.post(
          `${serverURL}/${API_PATHS.REFRESH_ACCESS_TOKEN}`,
          { refreshToken: current }
        );
        // Signed out while the request was in flight: don't bring the session back.
        if (refreshTokenRef.current !== current) return undefined;
        const newToken =
          response.data?.data?.access_token ?? response.data?.access_token;
        if (!newToken) {
          clearSession();
          return undefined;
        }
        localStorage.setItem("token", newToken);
        setToken(newToken);
        return newToken as string;
      } catch {
        if (refreshTokenRef.current === current) clearSession();
        return undefined;
      }
    })();

    refreshInFlightRef.current = request;
    request.finally(() => {
      if (refreshInFlightRef.current === request) {
        refreshInFlightRef.current = undefined;
      }
    });
    return request;
  }, [serverURL, clearSession]);

  const send = useCallback(
    (
      method: Methods,
      path: string,
      data?: any,
      config?: AxiosRequestConfig,
      extraUrl?: string
    ) => {
      return new Promise((resolve, reject) => {
        const url = `${extraUrl ? extraUrl : serverURL}/${path}`;

        const request = (authToken: string | null | undefined, retried: boolean) => {
          const headers: any = {
            authorization: `Bearer ${
              authToken ? authToken.toString() : import.meta.env.STORYBOOK_ACCESS_TOKEN
            }`,
          };

          axios({
            method,
            url,
            data,
            headers,
            ...config,
          })
            .then((response: AxiosResponse) => {
              if (response.status) {
                if (response.status === 200 || response.status === 201) {
                  resolve({
                    status: response.status,
                    data: response.data.data ?? response.data,
                    response: response,
                    statusText: "SUCCESS",
                    message: response.data.message,
                  });
                } else if (response.status === 422) {
                  reject({
                    status: response.status,
                    data: response.data?.data,
                    statusText: "ERROR",
                    response: response,
                    message: response.data.message,
                    errors: response.data?.errors,
                  });
                }
              } else {
                reject({
                  status: 500,
                  statusText: "UNKNOWN",
                  message: t("common:systemError"),
                });
              }
            })
            .catch(async (e: any) => {
              if (e.response) {
                if (e.response.status) {
                  const message = e.response.data?.message;
                  if (message === "jwt expired" && !retried) {
                    // An expired access token gets one refresh and one retry before the
                    // session ends. A failed refresh clears the session itself.
                    const newToken = await refreshAccessToken();
                    if (newToken) {
                      request(newToken, true);
                      return;
                    }
                  } else if (
                    message === "jwt expired" ||
                    message === t("common:organisationDeactivated")
                  ) {
                    clearSession();
                  }

                  reject({
                    status: e.response.status,
                    statusText: "ERROR",
                    errors: e.response.data?.errors,
                    message: e.response.data.message,
                  });
                } else {
                  reject({
                    statusText: "ERROR",
                    message: t("common:systemError"),
                  });
                }
              } else {
                reject({
                  statusText: "ERROR",
                  message: t("common:networkError"),
                });
              }
            });
        };

        request(token || localStorage.getItem("token"), false);
      }) as any;
    },
    [token, serverURL, refreshAccessToken, clearSession]
  );
  const post = useCallback(
    (
      path: string,
      data?: any,
      config?: AxiosRequestConfig,
      extraUrl?: string
    ) => {
      return send("post", path, data, config, extraUrl);
    },
    [send]
  );
  const put = useCallback(
    (path: string, data?: any, config?: AxiosRequestConfig) => {
      return send("put", path, data, config);
    },
    [send]
  );
  const get = useCallback(
    (path: string, config?: AxiosRequestConfig, extraUrl?: string) => {
      return send("get", path, undefined, config, extraUrl);
    },
    [send]
  );
  const patch = useCallback(
    (path: string, data?: any, config?: AxiosRequestConfig) => {
      return send("patch", path, data, config);
    },
    [send]
  );
  const del = useCallback(
    (path: string, config?: AxiosRequestConfig) => {
      return send("delete", path, config);
    },
    [send]
  );

  // updateToken() with no token is how every screen signs out, so it ends the whole
  // session; clearing only the access token left the refresh token and its timer alive.
  const updateToken = useCallback(
    async (newToken?: string) => {
      if (newToken) {
        localStorage.setItem("token", newToken);
        setToken(newToken);
      } else {
        clearSession();
      }
    },
    [clearSession]
  );

  const updateRefreshToken = useCallback(async (newRefreshToken?: string) => {
    refreshTokenRef.current = newRefreshToken || undefined;
    if (newRefreshToken) {
      localStorage.setItem("refresh_token", newRefreshToken);
      setRefreshToken(newRefreshToken);
    } else {
      localStorage.setItem("refresh_token", "");
      setRefreshToken(undefined);
    }
  }, []);

  // Refreshes 5 seconds before the access token expires, or at once if it already has.
  // Rescheduled whenever the token changes; the old timer is always cleared first.
  useEffect(() => {
    clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = undefined;
    if (!token) return;

    let exp: number | undefined;
    try {
      exp = (jwt_decode(token) as any)?.exp;
    } catch {
      return;
    }
    if (!exp) return;

    const delay = Math.max(exp * 1000 - Date.now() - 5000, 0);
    console.log(delay, "Remaining Token expire time");
    refreshTimerRef.current = setTimeout(() => {
      refreshAccessToken();
    }, delay);
    return () => clearTimeout(refreshTimerRef.current);
  }, [token, refreshAccessToken]);

  // Kept for existing callers. The refresh is now scheduled whenever the token changes.
  const removeToken = useCallback(() => undefined, []);

  return (
    <ConnectionContext.Provider
      value={{
        connection: {
          post,
          put,
          get,
          patch,
          delete: del,
          updateToken,
          updateRefreshToken,
          token,
          refreshToken,
          removeToken,
          statServerUrl,
        },
      }}
    >
      {children}
    </ConnectionContext.Provider>
  );
};

export default ConnectionContext;

export const useConnection = () => {
  const context = useContext(ConnectionContext);
  return context.connection!;
};
