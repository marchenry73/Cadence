// Cadence — build + backend configuration.
// The anon key is a public client key by design; row-level security is what
// protects the data. Never put a service_role key in this file.
export const CONFIG = {
  version: '2.5.0',
  build: '2026-08-20',
  supabaseUrl: 'https://eznsmotrmzeryduwkuuf.supabase.co',
  supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImV6bnNtb3RybXplcnlkdXdrdXVmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODYxMTk4MTMsImV4cCI6MjEwMTY5NTgxM30.bdAmERDDmZwl9Pve4Jz9zjBU9dtHqUHgjzvN_wDEd5k',
  imageBucket: 'block-images',
  maxImageBytes: 5 * 1024 * 1024,
  imageMaxEdge: 1600,
  // Local cache + offline outbox live in this IndexedDB database.
  dbName: 'cadence',
  dbVersion: 1
};

// Chosen to read clearly on both dawn (paper) and dusk (deep plum)
// surfaces, since a category keeps one color across both themes.
// Stone (last) is the one neutral, for admin-type categories; Settings'
// suggested "Admin" uses it. Append new colours: onboarding picks by index.
export const CATEGORY_COLORS = [
  '#E8604A', '#3E8E7E', '#8670B3', '#4F86C6',
  '#C97A3A', '#C15B7C', '#8FA84E', '#B54A42', '#8A7E70'
];

// Daybreak's accent family: coral by default, warmed toward its
// dawn/dusk neighbors rather than unrelated hues.
export const ACCENTS = ['#E8604A', '#C97A3A', '#6E5A8C', '#5E8563', '#B0473F'];
// Swatches are buttons whose only content is a colour. A hex code is a
// label a machine can read and a person cannot, so every colour either
// palette offers gets a translated name (`color.*`, read via colorName() in
// ui.js). A colour added to either list above needs a key here too;
// tools/test-control-state.js fails otherwise.
export const COLOR_KEYS = {
  '#E8604A': 'color.coral', '#C97A3A': 'color.amber', '#6E5A8C': 'color.plum',
  '#5E8563': 'color.moss', '#B0473F': 'color.brick',
  '#3E8E7E': 'color.teal', '#8670B3': 'color.violet', '#4F86C6': 'color.blue',
  '#C15B7C': 'color.rose', '#8FA84E': 'color.olive', '#B54A42': 'color.rust',
  '#8A7E70': 'color.stone'
};
