package org.caya.checkin;

import com.getcapacitor.BridgeActivity;

/**
 * The whole app is the web build in android/app/src/main/assets/public.
 * Capacitor autolinks its plugins from node_modules at Gradle configure time,
 * so there is nothing to register here.
 */
public class MainActivity extends BridgeActivity {}
