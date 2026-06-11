package com.manticore.assetengine.ar;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.opengl.GLES20;
import android.opengl.GLSurfaceView;
import android.opengl.Matrix;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.google.ar.core.Anchor;
import com.google.ar.core.ArCoreApk;
import com.google.ar.core.Camera;
import com.google.ar.core.Config;
import com.google.ar.core.Frame;
import com.google.ar.core.HitResult;
import com.google.ar.core.Plane;
import com.google.ar.core.Pose;
import com.google.ar.core.Session;
import com.google.ar.core.Trackable;
import com.google.ar.core.TrackingState;
import com.google.ar.core.exceptions.CameraNotAvailableException;

import org.json.JSONArray;

import java.util.ArrayList;
import java.util.List;

import javax.microedition.khronos.egl.EGLConfig;
import javax.microedition.khronos.opengles.GL10;

/**
 * AR room scanning (Pro): walk the room, aim the reticle at the floor in each
 * corner, tap "Mark corner". ARCore anchors each corner in world space; when
 * the user finishes, the corner positions (meters, floor plane) are returned
 * so the app can build a to-scale floor plan.
 */
public class ARScanActivity extends Activity implements GLSurfaceView.Renderer {

    /** Result extra: JSON array of [x, z] corner positions in meters. */
    public static final String EXTRA_POINTS = "points";

    private static final String TAG = "ARScan";
    private static final int REQ_CAMERA = 71;

    private GLSurfaceView surfaceView;
    private ScanOverlayView overlay;
    private TextView statusText;
    private Button markButton;
    private Button undoButton;
    private Button doneButton;

    private Session session;
    private boolean installRequested = false;
    private final BackgroundRenderer backgroundRenderer = new BackgroundRenderer();

    /** Corner anchors; touched on the GL thread, snapshot on the UI thread. */
    private final List<Anchor> corners = new ArrayList<>();
    private volatile boolean markRequested = false;
    private volatile int cornerCount = 0;
    private volatile boolean planeFound = false;

    private int viewWidth = 1;
    private int viewHeight = 1;
    private volatile boolean viewportChanged = false;

    // --- Lifecycle --------------------------------------------------------------

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        buildUi();
    }

    @Override
    protected void onResume() {
        super.onResume();
        // Always run the GL surface so the screen renders even while AR is
        // still starting (a paused surface lets the window background through).
        surfaceView.onResume();

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
            != PackageManager.PERMISSION_GRANTED) {
            statusText.setText("Camera permission needed for AR…");
            ActivityCompat.requestPermissions(
                this, new String[] {Manifest.permission.CAMERA}, REQ_CAMERA);
            return;
        }

        if (session == null) {
            try {
                // ARCore may need to be installed/updated from Play first.
                ArCoreApk.InstallStatus install =
                    ArCoreApk.getInstance().requestInstall(this, !installRequested);
                android.util.Log.i(TAG, "ARCore install status: " + install);
                if (install == ArCoreApk.InstallStatus.INSTALL_REQUESTED) {
                    installRequested = true;
                    statusText.setText("Installing Google Play Services for AR…");
                    return;
                }
                session = new Session(this);
                Config config = new Config(session);
                config.setPlaneFindingMode(Config.PlaneFindingMode.HORIZONTAL);
                config.setUpdateMode(Config.UpdateMode.LATEST_CAMERA_IMAGE);
                config.setFocusMode(Config.FocusMode.AUTO);
                session.configure(config);
                android.util.Log.i(TAG, "ARCore session created");
            } catch (Exception e) {
                android.util.Log.e(TAG, "Failed to create ARCore session", e);
                Toast.makeText(this, "AR is unavailable on this device.", Toast.LENGTH_LONG)
                    .show();
                setResult(RESULT_CANCELED);
                finish();
                return;
            }
        }

        try {
            session.resume();
            android.util.Log.i(TAG, "ARCore session resumed");
        } catch (CameraNotAvailableException e) {
            android.util.Log.e(TAG, "Camera not available", e);
            Toast.makeText(this, "Camera is in use by another app.", Toast.LENGTH_LONG).show();
            setResult(RESULT_CANCELED);
            finish();
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        surfaceView.onPause();
        if (session != null) {
            session.pause();
        }
    }

    @Override
    protected void onDestroy() {
        if (session != null) {
            session.close();
            session = null;
        }
        super.onDestroy();
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code == REQ_CAMERA
            && (results.length == 0 || results[0] != PackageManager.PERMISSION_GRANTED)) {
            Toast.makeText(this, "Camera permission is required for AR scanning.", Toast.LENGTH_LONG)
                .show();
            setResult(RESULT_CANCELED);
            finish();
        }
    }

    // --- UI ----------------------------------------------------------------------

    private void buildUi() {
        float dp = getResources().getDisplayMetrics().density;
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);

        surfaceView = new GLSurfaceView(this);
        surfaceView.setPreserveEGLContextOnPause(true);
        surfaceView.setEGLContextClientVersion(2);
        surfaceView.setRenderer(this);
        surfaceView.setRenderMode(GLSurfaceView.RENDERMODE_CONTINUOUSLY);
        root.addView(surfaceView, new FrameLayout.LayoutParams(-1, -1));

        overlay = new ScanOverlayView(this);
        root.addView(overlay, new FrameLayout.LayoutParams(-1, -1));

        // Status banner.
        statusText = new TextView(this);
        statusText.setTextColor(Color.WHITE);
        statusText.setBackgroundColor(Color.parseColor("#B30f172a"));
        statusText.setPadding((int) (16 * dp), (int) (14 * dp), (int) (16 * dp), (int) (14 * dp));
        statusText.setTextSize(14);
        statusText.setText("Move your phone slowly to find the floor…");
        FrameLayout.LayoutParams statusLp =
            new FrameLayout.LayoutParams(-1, -2, Gravity.TOP);
        statusLp.topMargin = (int) (36 * dp);
        root.addView(statusText, statusLp);

        // Bottom controls.
        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER);
        bar.setBackgroundColor(Color.parseColor("#CC0f172a"));
        bar.setPadding((int) (10 * dp), (int) (10 * dp), (int) (10 * dp), (int) (24 * dp));

        Button cancelButton = makeButton("✕", Color.parseColor("#334155"));
        cancelButton.setOnClickListener(v -> {
            setResult(RESULT_CANCELED);
            finish();
        });

        undoButton = makeButton("Undo", Color.parseColor("#334155"));
        undoButton.setOnClickListener(v ->
            surfaceView.queueEvent(() -> {
                synchronized (corners) {
                    if (!corners.isEmpty()) {
                        corners.remove(corners.size() - 1).detach();
                        cornerCount = corners.size();
                    }
                }
            }));

        markButton = makeButton("◎ Mark corner", Color.parseColor("#4f46e5"));
        markButton.setOnClickListener(v -> markRequested = true);

        doneButton = makeButton("Done", Color.parseColor("#059669"));
        doneButton.setOnClickListener(v -> finishWithResult());

        LinearLayout.LayoutParams small =
            new LinearLayout.LayoutParams(-2, -2);
        small.setMargins((int) (4 * dp), 0, (int) (4 * dp), 0);
        LinearLayout.LayoutParams big =
            new LinearLayout.LayoutParams(0, -2, 1f);
        big.setMargins((int) (4 * dp), 0, (int) (4 * dp), 0);

        bar.addView(cancelButton, small);
        bar.addView(undoButton, small);
        bar.addView(markButton, big);
        bar.addView(doneButton, small);

        root.addView(bar, new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM));
        setContentView(root);
    }

    private Button makeButton(String label, int color) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextColor(Color.WHITE);
        b.setBackgroundColor(color);
        return b;
    }

    private void finishWithResult() {
        Pose[] poses;
        synchronized (corners) {
            if (corners.size() < 3) {
                Toast.makeText(this, "Mark at least 3 corners first.", Toast.LENGTH_SHORT).show();
                return;
            }
            poses = new Pose[corners.size()];
            for (int i = 0; i < corners.size(); i++) poses[i] = corners.get(i).getPose();
        }
        JSONArray arr = new JSONArray();
        try {
            for (Pose pose : poses) {
                JSONArray p = new JSONArray();
                p.put((double) pose.tx());
                p.put((double) pose.tz());
                arr.put(p);
            }
        } catch (org.json.JSONException e) {
            // Only thrown for NaN/Infinite values, which valid poses never produce.
            Toast.makeText(this, "Scan failed — try again.", Toast.LENGTH_SHORT).show();
            return;
        }
        Intent data = new Intent();
        data.putExtra(EXTRA_POINTS, arr.toString());
        setResult(RESULT_OK, data);
        finish();
    }

    // --- GLSurfaceView.Renderer ----------------------------------------------------

    @Override
    public void onSurfaceCreated(GL10 gl, EGLConfig config) {
        GLES20.glClearColor(0f, 0f, 0f, 1f);
        backgroundRenderer.createOnGlThread();
    }

    @Override
    public void onSurfaceChanged(GL10 gl, int width, int height) {
        GLES20.glViewport(0, 0, width, height);
        viewWidth = width;
        viewHeight = height;
        viewportChanged = true;
    }

    @Override
    public void onDrawFrame(GL10 gl) {
        GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT | GLES20.GL_DEPTH_BUFFER_BIT);
        if (session == null) return;

        session.setCameraTextureName(backgroundRenderer.getTextureId());
        if (viewportChanged) {
            int rotation = getWindowManager().getDefaultDisplay().getRotation();
            session.setDisplayGeometry(rotation, viewWidth, viewHeight);
            viewportChanged = false;
        }

        Frame frame;
        try {
            frame = session.update();
        } catch (Exception e) {
            android.util.Log.w(TAG, "session.update failed: " + e);
            return;
        }
        Camera camera = frame.getCamera();
        backgroundRenderer.draw(frame);

        boolean tracking = camera.getTrackingState() == TrackingState.TRACKING;
        boolean foundPlane = false;
        for (Plane plane : session.getAllTrackables(Plane.class)) {
            if (plane.getType() == Plane.Type.HORIZONTAL_UPWARD_FACING
                && plane.getTrackingState() == TrackingState.TRACKING) {
                foundPlane = true;
                break;
            }
        }

        // Consume a pending "mark corner" tap: hit-test the screen center
        // against the detected floor and anchor the intersection.
        if (markRequested) {
            markRequested = false;
            if (tracking) {
                List<HitResult> hits = frame.hitTest(viewWidth / 2f, viewHeight / 2f);
                for (HitResult hit : hits) {
                    Trackable trackable = hit.getTrackable();
                    if (trackable instanceof Plane
                        && ((Plane) trackable).getType() == Plane.Type.HORIZONTAL_UPWARD_FACING) {
                        synchronized (corners) {
                            corners.add(hit.createAnchor());
                            cornerCount = corners.size();
                        }
                        break;
                    }
                }
            }
        }

        // Project corner anchors into screen space for the HUD.
        float[] viewM = new float[16];
        float[] projM = new float[16];
        float[] vp = new float[16];
        camera.getViewMatrix(viewM, 0);
        camera.getProjectionMatrix(projM, 0, 0.1f, 100f);
        Matrix.multiplyMM(vp, 0, projM, 0, viewM, 0);

        float[][] screenPts;
        synchronized (corners) {
            screenPts = new float[corners.size()][2];
            for (int i = 0; i < corners.size(); i++) {
                Pose pose = corners.get(i).getPose();
                float[] world = {pose.tx(), pose.ty(), pose.tz(), 1f};
                float[] clip = new float[4];
                Matrix.multiplyMV(clip, 0, vp, 0, world, 0);
                if (clip[3] > 0.01f) {
                    screenPts[i][0] = (clip[0] / clip[3] + 1f) / 2f * viewWidth;
                    screenPts[i][1] = (1f - clip[1] / clip[3]) / 2f * viewHeight;
                } else {
                    screenPts[i][0] = Float.NaN;
                    screenPts[i][1] = Float.NaN;
                }
            }
        }

        planeFound = foundPlane;
        overlay.update(screenPts, foundPlane);

        // Only touch the UI thread when the status actually changes.
        int statusKey = (foundPlane ? 1 : 0) * 1000 + cornerCount;
        if (statusKey != lastStatusKey) {
            lastStatusKey = statusKey;
            final int count = cornerCount;
            final boolean ready = foundPlane;
            runOnUiThread(() -> updateStatus(ready, count));
        }
    }

    private volatile int lastStatusKey = -1;

    private void updateStatus(boolean foundPlane, int count) {
        markButton.setEnabled(foundPlane);
        undoButton.setEnabled(count > 0);
        doneButton.setEnabled(count >= 3);
        if (!foundPlane) {
            statusText.setText("Move your phone slowly to find the floor…");
        } else if (count == 0) {
            statusText.setText("Floor locked ✓ — aim at a corner of the room and mark it.");
        } else if (count < 3) {
            statusText.setText(
                "Corner " + count + " set — walk to the next corner (" + (3 - count)
                    + "+ more needed).");
        } else {
            statusText.setText(
                count + " corners set — keep going around the room, then tap Done.");
        }
    }
}
