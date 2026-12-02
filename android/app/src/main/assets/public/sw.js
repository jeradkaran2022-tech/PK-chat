/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-aeb6ecaf'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-maskable-512x512.png",
    "revision": "5b99c42b4d19618430e2671cfdd2bdc7"
  }, {
    "url": "pwa-maskable-192x192.png",
    "revision": "ee861da65f8980f72d17dd59e47c91f7"
  }, {
    "url": "pwa-512x512.png",
    "revision": "5b99c42b4d19618430e2671cfdd2bdc7"
  }, {
    "url": "pwa-192x192.png",
    "revision": "ee861da65f8980f72d17dd59e47c91f7"
  }, {
    "url": "index.html",
    "revision": "cb279714bf6094ebf439b402156c149f"
  }, {
    "url": "icon-512.png",
    "revision": "5b99c42b4d19618430e2671cfdd2bdc7"
  }, {
    "url": "icon-192.png",
    "revision": "ee861da65f8980f72d17dd59e47c91f7"
  }, {
    "url": "favicon-32x32.png",
    "revision": "a8ca016658a996c53390d83a3a70fd68"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "194c513dc68876eff96642c37281ac07"
  }, {
    "url": "404.html",
    "revision": "cb279714bf6094ebf439b402156c149f"
  }, {
    "url": "store-icons/play-store-512.png",
    "revision": "5b99c42b4d19618430e2671cfdd2bdc7"
  }, {
    "url": "store-icons/app-store-1024.png",
    "revision": "ff6672a254932ae93efe0351b96e9339"
  }, {
    "url": "assets/world_peace_wallpaper_1795115031673-Dy4fS8JC.jpg",
    "revision": null
  }, {
    "url": "assets/workbox-window.prod.es5-Bd17z0YL.js",
    "revision": null
  }, {
    "url": "assets/web-Cw7giw4R.js",
    "revision": null
  }, {
    "url": "assets/wallpaper_romantic_1794593993856-BJE2Plzq.jpg",
    "revision": null
  }, {
    "url": "assets/wallpaper_ocean_1794593992160-B6eZFxyT.jpg",
    "revision": null
  }, {
    "url": "assets/wallpaper_nature_1794593992503-fh96hlyd.jpg",
    "revision": null
  }, {
    "url": "assets/wallpaper_mountains_1794593992311-D3Dv1aR_.jpg",
    "revision": null
  }, {
    "url": "assets/wallpaper_flowers_1794593992750-BGhOHIQr.jpg",
    "revision": null
  }, {
    "url": "assets/wallpaper_abstract_1794593993034-B58hdlTJ.jpg",
    "revision": null
  }, {
    "url": "assets/taj_mahal_tribute_1794778353258-BcoZmvEi.jpg",
    "revision": null
  }, {
    "url": "assets/index-DAsKhslP.css",
    "revision": null
  }, {
    "url": "assets/index-BMXBhds5.js",
    "revision": null
  }, {
    "url": "assets/aistudio/WhatsApp_Image_2026-11-27_at_5.16.20_PM_84498605.jpeg",
    "revision": null
  }, {
    "url": "assets/aistudio/WhatsApp_Image_2026-11-18_at_4.59.42_PM_e151f1c5.jpeg",
    "revision": null
  }, {
    "url": "manifest.json",
    "revision": "e6ba357a426c27e13b540b2cd98df11a"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html"), {
    denylist: [/^\/api\//]
  }));
  workbox.registerRoute(({
    url
  }) => url.pathname.startsWith("/api/"), new workbox.NetworkOnly(), 'GET');

}));
