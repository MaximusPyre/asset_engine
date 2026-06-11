package com.manticore.assetengine.ar;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.DashPathEffect;
import android.graphics.Paint;
import android.graphics.Path;
import android.view.View;

/**
 * 2D HUD drawn over the AR camera feed: a center reticle, the corner markers
 * the user has placed (projected to screen space), and the growing floor-plan
 * polygon connecting them.
 */
class ScanOverlayView extends View {

    private final Paint reticlePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint dotPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint dotTextPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint linePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint closePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint fillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);

    /** Projected corner points in screen px; NaN entries are behind camera. */
    private volatile float[][] points = new float[0][];
    private volatile boolean planeFound = false;

    ScanOverlayView(Context context) {
        super(context);
        float density = context.getResources().getDisplayMetrics().density;

        reticlePaint.setStyle(Paint.Style.STROKE);
        reticlePaint.setStrokeWidth(2.5f * density);

        dotPaint.setColor(Color.parseColor("#4f46e5"));
        dotPaint.setStyle(Paint.Style.FILL);

        dotTextPaint.setColor(Color.WHITE);
        dotTextPaint.setTextSize(11f * density);
        dotTextPaint.setTextAlign(Paint.Align.CENTER);
        dotTextPaint.setFakeBoldText(true);

        linePaint.setColor(Color.parseColor("#818cf8"));
        linePaint.setStyle(Paint.Style.STROKE);
        linePaint.setStrokeWidth(2.5f * density);

        closePaint.setColor(Color.parseColor("#a5b4fc"));
        closePaint.setStyle(Paint.Style.STROKE);
        closePaint.setStrokeWidth(2f * density);
        closePaint.setPathEffect(new DashPathEffect(new float[] {8 * density, 6 * density}, 0));

        fillPaint.setColor(Color.parseColor("#334f46e5"));
        fillPaint.setStyle(Paint.Style.FILL);
    }

    void update(float[][] newPoints, boolean newPlaneFound) {
        points = newPoints;
        planeFound = newPlaneFound;
        postInvalidate();
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        float density = getResources().getDisplayMetrics().density;
        float cx = getWidth() / 2f;
        float cy = getHeight() / 2f;

        float[][] pts = points;

        // Polygon fill + edges between visible consecutive points.
        if (pts.length >= 2) {
            if (pts.length >= 3) {
                Path path = new Path();
                boolean started = false;
                for (float[] p : pts) {
                    if (Float.isNaN(p[0])) continue;
                    if (!started) {
                        path.moveTo(p[0], p[1]);
                        started = true;
                    } else {
                        path.lineTo(p[0], p[1]);
                    }
                }
                if (started) {
                    path.close();
                    canvas.drawPath(path, fillPaint);
                }
            }
            for (int i = 1; i < pts.length; i++) {
                drawEdge(canvas, pts[i - 1], pts[i], linePaint);
            }
            if (pts.length >= 3) {
                drawEdge(canvas, pts[pts.length - 1], pts[0], closePaint);
            }
        }

        // Corner dots with their order number.
        float r = 11f * density;
        for (int i = 0; i < pts.length; i++) {
            if (Float.isNaN(pts[i][0])) continue;
            canvas.drawCircle(pts[i][0], pts[i][1], r, dotPaint);
            canvas.drawText(
                String.valueOf(i + 1),
                pts[i][0],
                pts[i][1] + 4f * density,
                dotTextPaint);
        }

        // Center reticle: green when a floor surface is locked, white otherwise.
        reticlePaint.setColor(planeFound ? Color.parseColor("#34d399") : Color.WHITE);
        float rr = 16f * density;
        canvas.drawCircle(cx, cy, rr, reticlePaint);
        canvas.drawLine(cx - rr * 1.6f, cy, cx - rr * 0.7f, cy, reticlePaint);
        canvas.drawLine(cx + rr * 0.7f, cy, cx + rr * 1.6f, cy, reticlePaint);
        canvas.drawLine(cx, cy - rr * 1.6f, cx, cy - rr * 0.7f, reticlePaint);
        canvas.drawLine(cx, cy + rr * 0.7f, cx, cy + rr * 1.6f, reticlePaint);
    }

    private void drawEdge(Canvas canvas, float[] a, float[] b, Paint paint) {
        if (Float.isNaN(a[0]) || Float.isNaN(b[0])) return;
        canvas.drawLine(a[0], a[1], b[0], b[1], paint);
    }
}
