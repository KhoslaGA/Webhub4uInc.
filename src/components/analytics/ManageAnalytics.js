"use client";
import styles from "./Consent.module.css";
export default function ManageAnalytics() {
  return (
    <button
      type="button"
      className={styles.manage}
      onClick={() => window.dispatchEvent(new Event("webhub-privacy"))}
    >
      Change analytics settings
    </button>
  );
}
