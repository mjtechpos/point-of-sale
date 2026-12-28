package com.barpos.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.Context;
import android.os.Build;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.OutputStream;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Sends receipt bytes to a paired classic (SPP) Bluetooth thermal printer. */
@SuppressLint("MissingPermission")
@CapacitorPlugin(name = "BtPrinter", permissions = { @Permission(alias = "bt", strings = { Manifest.permission.BLUETOOTH_CONNECT }) })
public class BtPrinterPlugin extends Plugin {
    private static final UUID SPP = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private final ExecutorService queue = Executors.newSingleThreadExecutor(); // one print at a time

    private boolean needsPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < 31 || getPermissionState("bt") == PermissionState.GRANTED) return false;
        requestPermissionForAlias("bt", call, "afterPermission");
        return true;
    }

    @PermissionCallback
    private void afterPermission(PluginCall call) {
        if (getPermissionState("bt") != PermissionState.GRANTED) {
            call.reject("Allow 'Nearby devices' for this app in the phone's settings.");
        } else if ("list".equals(call.getMethodName())) {
            list(call);
        } else {
            print(call);
        }
    }

    private BluetoothAdapter adapter() {
        BluetoothManager m = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        return m == null ? null : m.getAdapter();
    }

    @PluginMethod
    public void list(PluginCall call) {
        if (needsPermission(call)) return;
        BluetoothAdapter a = adapter();
        if (a == null || !a.isEnabled()) { call.reject("Turn Bluetooth on."); return; }
        JSArray devices = new JSArray();
        for (BluetoothDevice d : a.getBondedDevices()) {
            devices.put(new JSObject().put("name", d.getName()).put("address", d.getAddress()));
        }
        call.resolve(new JSObject().put("devices", devices));
    }

    @PluginMethod
    public void print(PluginCall call) {
        if (needsPermission(call)) return;
        BluetoothAdapter a = adapter();
        String address = call.getString("address");
        String data = call.getString("data");
        if (a == null || !a.isEnabled()) { call.reject("Turn Bluetooth on."); return; }
        if (address == null || data == null) { call.reject("Nothing to print."); return; }
        queue.execute(() -> {
            try (BluetoothSocket socket = a.getRemoteDevice(address).createRfcommSocketToServiceRecord(SPP)) {
                socket.connect();
                OutputStream out = socket.getOutputStream();
                byte[] bytes = Base64.decode(data, Base64.DEFAULT);
                for (int i = 0; i < bytes.length; i += 256) { // small printers drop data sent too fast
                    out.write(bytes, i, Math.min(256, bytes.length - i));
                    out.flush();
                    Thread.sleep(30);
                }
                Thread.sleep(500); // let the printer finish before closing
                call.resolve();
            } catch (Exception e) {
                call.reject("Could not print. Check the printer is on and near the phone.");
            }
        });
    }
}
