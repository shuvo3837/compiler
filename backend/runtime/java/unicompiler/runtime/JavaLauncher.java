package unicompiler.runtime;

import java.io.ByteArrayInputStream;
import java.io.OutputStream;
import java.io.PrintStream;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.nio.charset.StandardCharsets;

/**
 * Starts a user's program inside CheerpJ (a JVM running in the browser).
 * It supplies the prepared standard input, forwards System.out/System.err to
 * the page through native methods implemented in JavaScript, and reports an
 * uncaught exception with exit code 1 the way the java launcher does.
 *
 * The backend compiles this class (javac, never run on the server) and adds it
 * to the program's JAR. The native methods are implemented in JavaScript in
 * frontend/public/java-worker.js.
 */
public final class JavaLauncher {
    private JavaLauncher() {}

    static native String stdin();
    static native void emit(int fd, String text);
    static native void started();

    /** Buffers bytes and forwards complete UTF-8 text to JavaScript. */
    static final class NativeStream extends OutputStream {
        private final int fd;
        private byte[] buffer = new byte[8192];
        private int length;
        private long lastFlush = System.currentTimeMillis();

        NativeStream(int fd) { this.fd = fd; }

        @Override public synchronized void write(int b) {
            ensure(1);
            buffer[length++] = (byte) b;
            maybeFlush();
        }

        @Override public synchronized void write(byte[] bytes, int offset, int count) {
            ensure(count);
            System.arraycopy(bytes, offset, buffer, length, count);
            length += count;
            maybeFlush();
        }

        private void ensure(int extra) {
            if (length + extra > buffer.length) {
                byte[] bigger = new byte[Math.max(buffer.length * 2, length + extra)];
                System.arraycopy(buffer, 0, bigger, 0, length);
                buffer = bigger;
            }
        }

        private void maybeFlush() {
            if (length >= 4096 || System.currentTimeMillis() - lastFlush >= 50) flush();
        }

        @Override public synchronized void flush() {
            lastFlush = System.currentTimeMillis();
            int end = completeUtf8Length();
            if (end == 0) return;
            emit(fd, new String(buffer, 0, end, StandardCharsets.UTF_8));
            System.arraycopy(buffer, end, buffer, 0, length - end);
            length -= end;
        }

        /** Length of the buffer prefix that does not end inside a multi-byte character. */
        private int completeUtf8Length() {
            int i = length;
            int continuation = 0;
            while (i > 0 && continuation < 3 && (buffer[i - 1] & 0xC0) == 0x80) { i--; continuation++; }
            if (i == 0) return length;
            int lead = buffer[i - 1] & 0xFF;
            int needed = lead >= 0xF0 ? 3 : lead >= 0xE0 ? 2 : lead >= 0xC0 ? 1 : 0;
            return needed > continuation ? i - 1 : length;
        }
    }

    public static void main(String[] args) throws Exception {
        String mainClass = args[0];
        PrintStream out = new PrintStream(new NativeStream(1), true, "UTF-8");
        PrintStream err = new PrintStream(new NativeStream(2), true, "UTF-8");
        System.setIn(new ByteArrayInputStream(stdin().getBytes(StandardCharsets.UTF_8)));
        System.setOut(out);
        System.setErr(err);
        Runtime.getRuntime().addShutdownHook(new Thread(() -> { out.flush(); err.flush(); }));

        Method main;
        try {
            main = Class.forName(mainClass).getMethod("main", String[].class);
            if (!Modifier.isStatic(main.getModifiers())) throw new NoSuchMethodException();
        } catch (ClassNotFoundException | NoSuchMethodException e) {
            err.println("Error: Main method not found in class " + mainClass + ", please define the main method as:");
            err.println("   public static void main(String[] args)");
            err.flush();
            System.exit(1);
            return;
        }
        main.setAccessible(true);
        int status = 0;
        started();
        try {
            main.invoke(null, (Object) new String[0]);
        } catch (InvocationTargetException e) {
            Throwable cause = e.getCause();
            // Drop the launcher's own reflection frames, as the java launcher's trace has none.
            java.util.List<StackTraceElement> frames = new java.util.ArrayList<>();
            for (StackTraceElement frame : cause.getStackTrace()) {
                String owner = frame.getClassName();
                if (owner.startsWith("jdk.internal.reflect.") || owner.startsWith("java.lang.reflect.")
                        || owner.startsWith("unicompiler.runtime.")) continue;
                frames.add(frame);
            }
            cause.setStackTrace(frames.toArray(new StackTraceElement[0]));
            err.print("Exception in thread \"main\" ");
            cause.printStackTrace(err);
            status = 1;
        }
        out.flush();
        err.flush();
        System.exit(status);
    }
}
