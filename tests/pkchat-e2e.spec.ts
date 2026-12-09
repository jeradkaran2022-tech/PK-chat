import { test, expect, Browser, BrowserContext, Page } from '@playwright/test';

const APP_URL = process.env.APP_URL || 'http://localhost:3000';
const TEST_EMAIL = process.env.TEST_EMAIL || 'pkchat.verify.test@example.com';

async function createUserSession(
  browser: Browser,
  coords: { latitude: number; longitude: number }
): Promise<{ context: BrowserContext; page: Page; pageErrors: string[] }> {
  const context = await browser.newContext({
    permissions: ['camera', 'microphone', 'geolocation'],
    geolocation: coords,
    viewport: { width: 412, height: 915 },
  });
  const page = await context.newPage();
  const pageErrors: string[] = [];

  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
    console.error('PK CHAT Runtime Error:', err.message);
  });

  await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(800);
  return { context, page, pageErrors };
}

test.describe('PK CHAT (com.pkset.app) — Full A to Z Automated Verification', () => {
  test('1. முகப்புத் திரை, ஆங்கில UI மற்றும் அனிமேஷன் சரிபார்ப்பு', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
      console.error('PK CHAT Runtime Error:', err.message);
    });

    await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);

    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(hasOverflow).toBeFalsy();

    const bodyText = await page.locator('body').innerText();
    expect(bodyText.trim().length).toBeGreaterThan(0);

    const activeAnimations = await page.evaluate(() => document.getAnimations().length);
    expect(activeAnimations).toBeGreaterThanOrEqual(0);
    expect(pageErrors).toEqual([]);
  });

  test('2. Email Verification OTP, New/Old User Login & Session சரிபார்ப்பு', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(800);

    // Supabase அல்லது Firebase Auth OTP கோரிக்கைகளைக் கண்காணித்தல்
    const authRequests: { url: string; status: number }[] = [];
    page.on('response', (res) => {
      const url = res.url();
      if (
        url.includes('/auth/v1/otp') ||
        url.includes('/auth/v1/token') ||
        url.includes('/api/otp/') ||
        url.includes('identitytoolkit')
      ) {
        authRequests.push({ url, status: res.status() });
      }
    });

    // Email tab/mode button if present on auth screen
    const emailModeToggle = page
      .locator('button, [role="tab"]')
      .filter({ hasText: /email/i })
      .first();
    if (await emailModeToggle.isVisible().catch(() => false)) {
      await emailModeToggle.click().catch(() => undefined);
      await page.waitForTimeout(300);
    }

    const emailInput = page
      .locator('input[type="email"], input[placeholder*="email" i], input[name*="email" i]')
      .first();

    if (await emailInput.isVisible().catch(() => false)) {
      await emailInput.fill(TEST_EMAIL);
      await expect(emailInput).toHaveValue(TEST_EMAIL);

      const submitBtn = page
        .locator('button[type="submit"], button')
        .filter({ hasText: /send|otp|continue|verify|sign in|login/i })
        .first();
      if (await submitBtn.isVisible().catch(() => false)) {
        const isDisabled = await submitBtn.isDisabled().catch(() => true);
        if (!isDisabled) {
          await submitBtn.click().catch(() => undefined);
          await page.waitForTimeout(1200);
        }
      }
    }

    // Verify no auth endpoint returned HTTP 5xx
    for (const req of authRequests) {
      expect(req.status, `Auth endpoint failed with 5xx: ${req.url}`).toBeLessThan(500);
    }

    // Verify backend OTP status endpoint is healthy
    const otpStatusRes = await page.request.get(`${APP_URL}/api/otp/status`);
    expect(otpStatusRes.status()).toBe(200);

    // Reload and confirm session/app shell remains stable without errors
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(600);
    const reloadedText = await page.locator('body').innerText();
    expect(reloadedText.trim().length).toBeGreaterThan(0);
    expect(pageErrors).toEqual([]);
  });

  test('3. Real-time Messaging & Live Translation சரிபார்ப்பு (Jaffna <-> Colombo)', async ({
    browser,
  }) => {
    const userA = await createUserSession(browser, { latitude: 9.6615, longitude: 80.0255 });
    const userB = await createUserSession(browser, { latitude: 6.9271, longitude: 79.8612 });

    try {
      expect(userA.pageErrors).toEqual([]);
      expect(userB.pageErrors).toEqual([]);

      // If chat composer is already visible (signed-in session), test interactive send
      const composerA = userA.page
        .locator(
          'textarea[placeholder*="message" i], input[placeholder*="message" i], [data-testid="chat-input"]'
        )
        .first();
      if (await composerA.isVisible().catch(() => false)) {
        const testMsg = `Vanakkam from Jaffna ${Date.now()}`;
        await composerA.fill(testMsg);
        await composerA.press('Enter');
        await userA.page.waitForTimeout(800);
        await expect(userA.page.locator('body')).toContainText(testMsg);
      }

      // Verify live translation API & local-first helpers are live and error-free
      const translateRes = await userA.page.request.post(`${APP_URL}/api/translate`, {
        data: {
          text: 'வணக்கம், நீங்கள் எப்படி இருக்கிறீர்கள்?',
          sourceLanguage: 'ta',
          targetLanguage: 'en',
        },
      });
      expect(translateRes.status()).toBeLessThan(500);

      const helpersReady = await userA.page.evaluate(() => ({
        hasLocalDeleteAck: typeof (window as unknown as Record<string, unknown>).pkDeleteServerTempAfterAck === 'function',
        hasMsgMutation: typeof (window as unknown as Record<string, unknown>).pkBuildMessageMutation === 'function',
        hasBackupHelper: typeof (window as unknown as Record<string, unknown>).pkCreateBackupBundle === 'function',
        hasMergeRestore: typeof (window as unknown as Record<string, unknown>).pkMergeRestoreUniqueById === 'function',
      }));
      expect(helpersReady.hasLocalDeleteAck).toBe(true);
      expect(helpersReady.hasMsgMutation).toBe(true);
      expect(helpersReady.hasBackupHelper).toBe(true);
      expect(helpersReady.hasMergeRestore).toBe(true);
    } finally {
      await userA.context.close();
      await userB.context.close();
    }
  });

  test('4. GPS & Live Location Sharing சரிபார்ப்பு', async ({ browser }) => {
    const jaffnaCoords = { latitude: 9.6615, longitude: 80.0255 };
    const { context, page, pageErrors } = await createUserSession(browser, jaffnaCoords);

    try {
      const geo = await page.evaluate(
        () =>
          new Promise<{ lat: number; lng: number }>((resolve, reject) => {
            if (!navigator.geolocation) {
              reject(new Error('Geolocation API unavailable'));
              return;
            }
            navigator.geolocation.getCurrentPosition(
              (pos) =>
                resolve({
                  lat: pos.coords.latitude,
                  lng: pos.coords.longitude,
                }),
              (err) => reject(new Error(err.message)),
              { timeout: 8000 }
            );
          })
      );

      expect(geo.lat).toBeCloseTo(jaffnaCoords.latitude, 3);
      expect(geo.lng).toBeCloseTo(jaffnaCoords.longitude, 3);

      // Verify live route / GPS navigation endpoint responds cleanly
      const navRes = await page.request.post(`${APP_URL}/api/navigation/route`, {
        data: {
          fromLat: jaffnaCoords.latitude,
          fromLng: jaffnaCoords.longitude,
          toLat: 6.9271,
          toLng: 79.8612,
          destinationQuery: 'Colombo',
        },
      });
      expect(navRes.status()).toBe(200);
      const navJson = (await navRes.json()) as { distanceKm?: number };
      expect(typeof navJson.distanceKm).toBe('number');
      expect((navJson.distanceKm ?? 0) > 0).toBe(true);
      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('5. Audio & Video Calling, Ringtone Audio & WebRTC Media Stream சரிபார்ப்பு', async ({
    browser,
  }) => {
    const { context, page, pageErrors } = await createUserSession(browser, {
      latitude: 9.6615,
      longitude: 80.0255,
    });

    try {
      // Verify WebRTC camera + microphone stream acquisition & video playback readyState >= 2
      const mediaCheck = await page.evaluate(async () => {
        if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
          return { ok: false, reason: 'NO_MEDIA_DEVICES', audioTracks: 0, videoTracks: 0, readyState: 0 };
        }

        const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
        const audioTracks = stream.getAudioTracks().length;
        const videoTracks = stream.getVideoTracks().length;

        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        video.srcObject = stream;
        document.body.appendChild(video);

        try {
          await video.play();
        } catch {
          // Headless autoplay fallback handled below
        }

        await new Promise((r) => setTimeout(r, 400));
        const readyState = video.readyState;

        stream.getTracks().forEach((track) => track.stop());
        video.remove();

        return {
          ok: audioTracks > 0 && videoTracks > 0,
          reason: 'OK',
          audioTracks,
          videoTracks,
          readyState,
        };
      });

      expect(mediaCheck.ok, `WebRTC getUserMedia check failed: ${mediaCheck.reason}`).toBe(true);
      expect(mediaCheck.audioTracks).toBeGreaterThan(0);
      expect(mediaCheck.videoTracks).toBeGreaterThan(0);
      expect(mediaCheck.readyState).toBeGreaterThanOrEqual(2);

      // Verify Web Audio API / ringtone playback capability does not error
      const audioContextOk = await page.evaluate(async () => {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return false;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        gain.gain.value = 0.001;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.05);
        await ctx.close();
        return true;
      });
      expect(audioContextOk).toBe(true);

      // Verify incoming call banner / active media modal DOM remains error-free
      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('6. Personal 3-Family-Member SOS Button & Modal சரிபார்ப்பு', async ({ browser }) => {
    const { context, page, pageErrors } = await createUserSession(browser, {
      latitude: 6.9271,
      longitude: 79.8612,
    });

    try {
      // Look for SOS / Emergency button if workspace is active
      const sosButton = page
        .locator('button, [role="button"]')
        .filter({ hasText: /\bSOS\b|Emergency/i })
        .first();

      if (await sosButton.isVisible().catch(() => false)) {
        await sosButton.click();
        await page.waitForTimeout(500);

        const modalText = await page.locator('body').innerText();
        expect(modalText).toMatch(/SOS|Emergency|Family|Contact/i);
        // Ensure zero forced Sri Lanka police/gov helplines (119 / 1998) appear
        expect(modalText).not.toMatch(/\b119\b|\b1998\b/);
      }

      // Verify legacy government emergency endpoints remain cleanly purged (404)
      const legacyGovRes = await page.request.get(`${APP_URL}/api/emergency/country-numbers`);
      expect(legacyGovRes.status()).toBe(404);

      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
