package com.manticore.assetengine.print;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Rect;
import android.graphics.pdf.PdfDocument;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintDocumentInfo;
import android.print.PrintManager;
import android.util.Base64;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.FileOutputStream;
import java.util.Locale;

/**
 * Thermal label printing for CUPS / DroidPrint. Android's generic print path
 * defaults to 4×6; CUPS queues expect IPP media keywords like
 * {@code custom_2.25x1.25in_2.25x1.25in} (Mopria/DroidPrint), not generic
 * Android sizes like Letter or 4×6. We emit a single-page PDF at the exact
 * size and request that media id in {@link PrintAttributes}.
 */
@CapacitorPlugin(name = "ManticoreLabelPrint")
public class ManticoreLabelPrintPlugin extends Plugin {

    @PluginMethod
    public void print(PluginCall call) {
        String data = call.getString("data");
        Double widthMm = call.getDouble("widthMm");
        Double heightMm = call.getDouble("heightMm");
        String cupsMediaId = call.getString("cupsMediaId");
        String ippMediaKeyword = call.getString("ippMediaKeyword");
        String name = call.getString("name", "Label");

        if (data == null || widthMm == null || heightMm == null) {
            call.reject("data, widthMm, and heightMm are required");
            return;
        }
        if (widthMm <= 0 || heightMm <= 0) {
            call.reject("widthMm and heightMm must be positive");
            return;
        }

        byte[] pngBytes = Base64.decode(data, Base64.DEFAULT);
        Bitmap bitmap = BitmapFactory.decodeByteArray(pngBytes, 0, pngBytes.length);
        if (bitmap == null) {
            call.reject("Could not decode label image");
            return;
        }

        final double w = widthMm;
        final double h = heightMm;
        final String mediaId =
            ippMediaKeyword != null && !ippMediaKeyword.isEmpty()
                ? ippMediaKeyword
                : cupsMediaId != null && !cupsMediaId.isEmpty()
                    ? cupsMediaId
                    : cupsMediaIdFromMm(w, h);
        final String jobName = name;
        final Context ctx = getContext();

        getActivity().runOnUiThread(() -> {
            PrintManager printManager = (PrintManager) ctx.getSystemService(Context.PRINT_SERVICE);
            if (printManager == null) {
                bitmap.recycle();
                call.reject("Print service not available");
                return;
            }

            PrintAttributes attrs = buildPrintAttributes(w, h, mediaId);
            PrintDocumentAdapter adapter =
                new LabelPdfAdapter(ctx, bitmap, attrs, jobName, w, h);
            printManager.print(jobName, adapter, attrs);
            call.resolve();
        });
    }

    /** CUPS PPD PageSize token, e.g. {@code w162h90} for 2.25×1.25″ (PostScript points). */
    static String cupsMediaIdFromMm(double widthMm, double heightMm) {
        int wPt = (int) Math.round(widthMm / 25.4 * 72.0);
        int hPt = (int) Math.round(heightMm / 25.4 * 72.0);
        return String.format(Locale.US, "w%dh%d", wPt, hPt);
    }

    private static PrintAttributes buildPrintAttributes(
        double widthMm,
        double heightMm,
        String cupsMediaId
    ) {
        int wMils = mmToMils(widthMm);
        int hMils = mmToMils(heightMm);
        int shortMils = Math.min(wMils, hMils);
        int longMils = Math.max(wMils, hMils);

        double inW = widthMm / 25.4;
        double inH = heightMm / 25.4;
        String label = String.format(Locale.US, "%.2f × %.2f in", inW, inH);

        PrintAttributes.MediaSize media =
            new PrintAttributes.MediaSize(cupsMediaId, label, shortMils, longMils);
        if (widthMm >= heightMm) {
            media = media.asLandscape();
        } else {
            media = media.asPortrait();
        }

        return new PrintAttributes.Builder()
            .setMediaSize(media)
            .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
            .setColorMode(PrintAttributes.COLOR_MODE_MONOCHROME)
            .setResolution(new PrintAttributes.Resolution("label300", "300 dpi", 300, 300))
            .build();
    }

    private static int mmToMils(double mm) {
        return (int) Math.round(mm / 25.4 * 1000.0);
    }

    private static final class LabelPdfAdapter extends PrintDocumentAdapter {

        private final Context context;
        private final Bitmap bitmap;
        private final PrintAttributes attributes;
        private final String jobName;

        private final double widthMm;
        private final double heightMm;

        LabelPdfAdapter(
            Context context,
            Bitmap bitmap,
            PrintAttributes attributes,
            String jobName,
            double widthMm,
            double heightMm
        ) {
            this.context = context;
            this.bitmap = bitmap;
            this.attributes = attributes;
            this.jobName = jobName;
            this.widthMm = widthMm;
            this.heightMm = heightMm;
        }

        @Override
        public void onLayout(
            PrintAttributes oldAttributes,
            PrintAttributes newAttributes,
            CancellationSignal cancellationSignal,
            LayoutResultCallback callback,
            Bundle extras
        ) {
            if (cancellationSignal.isCanceled()) {
                callback.onLayoutCancelled();
                return;
            }
            PrintDocumentInfo info =
                new PrintDocumentInfo.Builder(jobName)
                    .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
                    .setPageCount(1)
                    .build();
            callback.onLayoutFinished(info, true);
        }

        @Override
        public void onWrite(
            PageRange[] pages,
            ParcelFileDescriptor destination,
            CancellationSignal cancellationSignal,
            WriteResultCallback callback
        ) {
            if (cancellationSignal.isCanceled()) {
                callback.onWriteCancelled();
                return;
            }
            PdfDocument pdf = new PdfDocument();
            try {
                int widthPt = (int) Math.round(widthMm / 25.4 * 72.0);
                int heightPt = (int) Math.round(heightMm / 25.4 * 72.0);
                PdfDocument.PageInfo pageInfo =
                    new PdfDocument.PageInfo.Builder(widthPt, heightPt, 1).create();
                PdfDocument.Page page = pdf.startPage(pageInfo);
                Canvas canvas = page.getCanvas();
                Rect dest = new Rect(0, 0, widthPt, heightPt);
                canvas.drawBitmap(bitmap, null, dest, null);
                pdf.finishPage(page);
                pdf.writeTo(new FileOutputStream(destination.getFileDescriptor()));
                callback.onWriteFinished(new PageRange[] { PageRange.ALL_PAGES });
            } catch (Exception e) {
                callback.onWriteFailed(e.getMessage());
            } finally {
                pdf.close();
                bitmap.recycle();
            }
        }
    }
}
