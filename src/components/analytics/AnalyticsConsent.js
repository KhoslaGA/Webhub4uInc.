"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import styles from "./Consent.module.css";

const key = "webhub.analytics.v1";
const code = process.env.NEXT_PUBLIC_WEBHUB_GA_ID;
const configured = /^G-[A-Z0-9]{6,20}$/.test(code || "");

function decision() {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function cleanLocation() {
  const url = new URL(location.origin + location.pathname);
  const params = new URLSearchParams(location.search);
  for (const k of ["utm_source", "utm_medium", "utm_campaign"]) {
    const val = params.get(k) || "";
    if (/^[a-z][a-z0-9_-]{0,49}$/i.test(val)) url.searchParams.set(k, val);
  }
  return url.href;
}
function revoke() {
  const active = window.webhubAnalyticsConsent;
  window.webhubAnalyticsConsent = false;
  window["ga-disable-" + code] = true;
  if (active) {
    window.gtag = undefined;
    for (const c of document.cookie.split(";")) {
      const name = c.split("=")[0].trim();
      if (!/^_ga(?:_|$)/.test(name)) continue;
      for (const domain of [
        "",
        "; Domain=" + location.hostname,
        "; Domain=webhub4u.com",
      ]) {
        document.cookie = name + "=; Max-Age=0; Path=/" + domain;
      }
    }
    location.reload();
  }
}
function start() {
  if (window.webhubAnalyticsConsent) return;
  window["ga-disable-" + code] = false;
  window.webhubAnalyticsConsent = true;
  // Separate queue. Do not replay pre-consent events from the site data layer.
  window.whAnalytics = [];
  function command() {
    window.whAnalytics.push(arguments);
  }
  window.gtag = (action, name, params = {}) => {
    if (!window.webhubAnalyticsConsent || action !== "event") return;
    const allowed = {
      page_view: [],
      call_click: ["source"],
      roi_calc_complete: ["first_interaction"],
      enquiry_draft_requested: [
        "entry_page",
        "service",
        "method",
        "test_traffic",
      ],
    };
    if (!Object.hasOwn(allowed, name)) return;
    const fields = { page_location: cleanLocation(), send_to: code };
    for (const field of allowed[name])
      if (params[field] !== undefined) fields[field] = params[field];
    command("event", name, fields);
  };
  command("consent", "default", {
    analytics_storage: "granted",
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
  });
  const settings = {
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    page_location: cleanLocation(),
    page_referrer: document.referrer ? new URL(document.referrer).origin : "",
  };
  // Apply these to automatic tag initialization as well as the explicit destination.
  command("set", settings);
  command("js", new Date());
  command("config", code, settings);
  const el = document.createElement("script");
  el.src =
    "https://www.googletagmanager.com/gtag/js?id=" + code + "&l=whAnalytics";
  el.async = true;
  el.referrerPolicy = "origin";
  document.head.appendChild(el);
}
export default function AnalyticsConsent() {
  const [choice, setChoice] = useState(null);
  const [open, setOpen] = useState(false);
  const path = usePathname();
  const last = useRef(null);
  useEffect(() => {
    if (!configured) return;
    const restore = () => {
      const v = decision();
      if (v !== "yes") revoke();
      setChoice(v);
      setOpen(v !== "no" && v !== "yes");
    };
    restore();
    const change = (e) => {
      if (e.key === key || e.key === null) restore();
    };
    const manage = () => setOpen(true);
    window.addEventListener("storage", change);
    window.addEventListener("webhub-privacy", manage);
    return () => {
      window.removeEventListener("storage", change);
      window.removeEventListener("webhub-privacy", manage);
    };
  }, []);
  useEffect(() => {
    if (!configured || choice !== "yes" || !path) return;
    start();
    if (last.current !== path) window.gtag("event", "page_view");
    last.current = path;
  }, [choice, path]);
  const decide = (v) => {
    try {
      localStorage.setItem(key, v);
    } catch {
      /* this page only */
    }
    if (v === "no") revoke();
    setChoice(v);
    setOpen(false);
  };
  if (!configured || !open) return null;
  return (
    <aside className={styles.panel} aria-label="Analytics preferences">
      <h2>Allow analytics cookies?</h2>
      <p>
        Google Analytics helps us see which pages people visit and how they find
        us. It stays off unless you allow it. Change your choice in{" "}
        <a href="/privacy-policy">Privacy</a>.
      </p>
      <div>
        <button onClick={() => decide("no")}>Decline</button>
        <button onClick={() => decide("yes")}>Allow analytics</button>
      </div>
    </aside>
  );
}
