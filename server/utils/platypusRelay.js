// utils/platypusRelay.js
//
// Fire-and-forget relay of landing-wave form submissions into the
// platypus-platform admin telemetry surface (SignupTelemetry +
// ParentInterest). The platform's POST /auth/lead persists the lead so
// it appears alongside in-app signups in /signup-telemetry — without
// this relay, landing-page leads were only ever in Mongo + Telegram.
//
// `silent: true` suppresses the platform's own Telegram alert because
// telegram.js here has already sent one. Failures are swallowed so the
// form submission never breaks when the platform API is down.

import axios from 'axios';
import { UAParser } from 'ua-parser-js';

const ipGeoCache = new Map();

/**
 * Resolve `IP → { city, regionName, country }` via ip-api.com free
 * tier. Mirrors the telegram.js helper but returns the structured
 * object (not the joined string) so the platform's SignupTelemetry
 * row gets each field separately.
 */
async function resolveIpGeoStructured(ip) {
    if (!ip || ip === 'unknown') return null;
    const clean = ip.split(',')[0].trim().replace(/^::ffff:/, '');
    if (!clean || clean === '::1' || clean.startsWith('127.') || clean.startsWith('10.') || clean.startsWith('172.') || clean.startsWith('192.168.')) {
        return null;
    }
    if (ipGeoCache.has(clean)) return ipGeoCache.get(clean);
    try {
        const r = await axios.get(`http://ip-api.com/json/${clean}`, {
            params: { fields: 'status,city,regionName,country' },
            timeout: 1500,
        });
        if (r.data?.status === 'success') {
            const out = {
                city: r.data.city || null,
                state: r.data.regionName || null,
                country: r.data.country || null,
            };
            ipGeoCache.set(clean, out);
            return out;
        }
    } catch (_) { /* fall through */ }
    ipGeoCache.set(clean, null);
    return null;
}

function parseUA(ua) {
    if (!ua) return { deviceModel: null, osName: null, osVersion: null };
    try {
        const p = new UAParser(ua).getResult();
        const device = [p.device.vendor, p.device.model].filter(Boolean).join(' ').trim() || null;
        return {
            deviceModel: device,
            osName: p.os.name || null,
            osVersion: p.os.version || null,
        };
    } catch (_) {
        return { deviceModel: null, osName: null, osVersion: null };
    }
}

/**
 * Send a single lead to the platypus-platform API. Fire-and-forget —
 * caller should not await. Pass the raw req-derived ip + UA strings so
 * the platform records the actual visitor, not our server.
 *
 * @param {Object} input
 * @param {string} input.phone           — Required. 10-digit IN phone (with or without +91).
 * @param {'PARENT'|'GUARDIAN'} input.role — Required. Maps to ParentInterest.role.
 * @param {string} input.source          — Free-form attribution slug ('landing/booking', 'landing/partial', 'landing/jobs/dog-walker', ...).
 * @param {string|null} input.name
 * @param {string|null} input.email
 * @param {string|null} input.notes      — Short free-text (e.g. lead temperature, status).
 * @param {Object|null} input.metadata   — Role-specific payload (dogs[], availability, etc.).
 * @param {string|null} input.ip         — Client IP (from req.headers['x-forwarded-for'] / req.ip).
 * @param {string|null} input.userAgent  — Client UA string.
 */
export async function relayLeadToPlatypus(input) {
    const apiBase = process.env.PLATYPUS_API_URL;
    if (!apiBase) {
        // Not configured — skip silently. Don't log on every request;
        // ops can verify via env presence.
        return { skipped: 'no_api_url' };
    }
    if (!input || !input.phone) return { skipped: 'no_phone' };

    try {
        const ua = parseUA(input.userAgent);
        const geo = await resolveIpGeoStructured(input.ip);

        const body = {
            phone: input.phone,
            role: input.role || 'PARENT',
            source: input.source || 'landing',
            silent: true, // landing-wave already sent its own Telegram alert
            name: input.name ?? null,
            email: input.email ?? null,
            notes: input.notes ?? null,
            metadata: input.metadata ?? null,
            clientIp: input.ip ?? null,
            clientUserAgent: input.userAgent ?? null,
            deviceModel: ua.deviceModel,
            osName: ua.osName,
            osVersion: ua.osVersion,
            ipCity: geo?.city ?? null,
            ipState: geo?.state ?? null,
            ipCountry: geo?.country ?? null,
        };

        await axios.post(`${apiBase}/api/v1/auth/lead`, body, { timeout: 4000 });
        return { ok: true };
    } catch (err) {
        // Never fail the parent form submission because of relay issues.
        console.warn('⚠️  Platypus relay failed (non-critical):', err?.response?.status || err?.message);
        return { skipped: 'relay_failed' };
    }
}
