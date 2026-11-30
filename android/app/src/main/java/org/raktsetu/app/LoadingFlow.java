package org.raktsetu.app;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.Shader;
import android.view.View;

final class LoadingFlow extends View {
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RadialGradient cell = new RadialGradient(-0.13f, -0.17f, 1.22f,
        new int[]{Color.rgb(224, 49, 90), Color.rgb(106, 22, 52), Color.rgb(244, 106, 136), Color.rgb(108, 18, 50)},
        new float[]{0f, .45f, .72f, 1f}, Shader.TileMode.CLAMP);
    private float phase;

    LoadingFlow(Context context) {
        super(context);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    void setPhase(float phase) {
        this.phase = phase;
        invalidate();
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        final float scale = Math.min(getWidth() / 200f, getHeight() / 140f);
        canvas.save();
        canvas.translate(getWidth() / 2f, getHeight() / 2f);
        canvas.scale(scale, scale);
        ring(canvas, -27f, 90f, 29f, 0x77f799b2);
        ring(canvas, -27f, 73f, 23f, 0x51e583a0);
        ring(canvas, 19f, 94f, 40f, 0x38996086);
        drawCell(canvas, 46f, -36f, 25f, 22f, .2f);
        drawCell(canvas, 0, -1f, 43f, -37f, .05f);
        drawCell(canvas, -51f, 31f, 25f, -21f, .62f);
        drawCell(canvas, 52f, 32f, 16f, 34f, .74f);
        paint.setColor(0xfffdadc2);
        canvas.drawCircle(-75f, -18f, 2.1f, paint);
        canvas.drawCircle(85f, -17f, 1.6f, paint);
        canvas.restore();
    }

    private void ring(Canvas canvas, float angle, float width, float height, int color) {
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(.8f);
        paint.setColor(color);
        canvas.save();
        canvas.rotate(angle);
        canvas.drawOval(-width, -height, width, height, paint);
        canvas.restore();
        paint.setStyle(Paint.Style.FILL);
    }

    private void drawCell(Canvas canvas, float x, float y, float radius, float tilt, float offset) {
        final float motion = (float) Math.sin((phase + offset) * 2 * Math.PI);
        canvas.save();
        canvas.translate(x + motion * 6, y - motion * 5);
        canvas.rotate(tilt + motion * 13);
        canvas.scale(radius, radius * (.64f + motion * .11f));
        paint.setAlpha(255);
        paint.setShader(cell);
        canvas.drawOval(-1f, -1f, 1f, 1f, paint);
        paint.setShader(null);
        canvas.restore();
    }
}
