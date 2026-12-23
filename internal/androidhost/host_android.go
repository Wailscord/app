//go:build android && cgo

package androidhost

/*
#cgo LDFLAGS: -llog
#include <android/log.h>
#include <jni.h>
#include <stdlib.h>

static JavaVM *vm;
static jclass host;
static jmethodID hostCall;

static int hostAttach(JNIEnv *env, jclass cls) {
	if ((*env)->GetJavaVM(env, &vm) != 0) return 0;
	host = (*env)->NewGlobalRef(env, cls);
	hostCall = (*env)->GetStaticMethodID(env, cls, "call", "(Ljava/lang/String;[B)[B");
	return host != NULL && hostCall != NULL;
}

static jbyteArray newBytes(JNIEnv *env, const void *data, jsize size) {
	jbyteArray out = (*env)->NewByteArray(env, size);
	if (out != NULL && size > 0) (*env)->SetByteArrayRegion(env, out, 0, size, (const jbyte *)data);
	return out;
}

static jsize bytesLength(JNIEnv *env, jbyteArray data) { return (*env)->GetArrayLength(env, data); }

static void readBytes(JNIEnv *env, jbyteArray data, void *out, jsize size) {
	(*env)->GetByteArrayRegion(env, data, 0, size, (jbyte *)out);
}

static void writeBytes(JNIEnv *env, jbyteArray data, jint offset, const void *in, jsize size) {
	(*env)->SetByteArrayRegion(env, data, offset, size, (const jbyte *)in);
}

static void *callHost(const char *method, const void *arg, jsize size, jsize *length) {
	JNIEnv *env = NULL;
	int attached = 0;
	if ((*vm)->GetEnv(vm, (void **)&env, JNI_VERSION_1_6) == JNI_EDETACHED) {
		if ((*vm)->AttachCurrentThread(vm, &env, NULL) != 0) return NULL;
		attached = 1;
	}
	void *result = NULL;
	jstring name = (*env)->NewStringUTF(env, method);
	jbyteArray in = newBytes(env, arg, size);
	jbyteArray out = NULL;
	if (name != NULL && in != NULL) out = (*env)->CallStaticObjectMethod(env, host, hostCall, name, in);
	if ((*env)->ExceptionCheck(env)) {
		(*env)->ExceptionDescribe(env);
		(*env)->ExceptionClear(env);
		out = NULL;
	}
	if (out != NULL) {
		*length = bytesLength(env, out);
		result = malloc(*length > 0 ? *length : 1);
		if (result != NULL) readBytes(env, out, result, *length);
	}
	if (attached) {
		(*vm)->DetachCurrentThread(vm);
	} else {
		(*env)->DeleteLocalRef(env, name);
		(*env)->DeleteLocalRef(env, in);
		if (out != NULL) (*env)->DeleteLocalRef(env, out);
	}
	return result;
}

static void logLine(const char *line) { __android_log_write(ANDROID_LOG_INFO, "Wailscord", line); }
*/
import "C"

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"runtime"
	"unsafe"
)

//export Java_com_wails_app_WailscordHost_nativeAttach
func Java_com_wails_app_WailscordHost_nativeAttach(env *C.JNIEnv, class C.jclass) C.jboolean {
	return C.jboolean(C.hostAttach(env, class))
}

func call(method string, arg, result any) error {
	in, err := json.Marshal(arg)
	if err != nil {
		return err
	}
	name := C.CString(method)
	defer C.free(unsafe.Pointer(name))
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	var length C.jsize
	raw := C.callHost(name, unsafe.Pointer(&in[0]), C.jsize(len(in)), &length)
	if raw == nil {
		return fmt.Errorf("android host: %s failed", method)
	}
	defer C.free(raw)
	out := C.GoBytes(raw, C.int(length))
	var failure struct {
		Error string `json:"error"`
	}
	if err := json.Unmarshal(out, &failure); err != nil {
		return fmt.Errorf("android host: %s: %w", method, err)
	}
	if failure.Error != "" {
		return errors.New(failure.Error)
	}
	if result == nil {
		return nil
	}
	return json.Unmarshal(out, result)
}

type LogWriter struct{}

func (LogWriter) Write(p []byte) (int, error) {
	line := C.CString(string(bytes.TrimRight(p, "\n")))
	defer C.free(unsafe.Pointer(line))
	C.logLine(line)
	return len(p), nil
}

func goBytes(env *C.JNIEnv, data C.jbyteArray) []byte {
	out := make([]byte, C.bytesLength(env, data))
	if len(out) > 0 {
		C.readBytes(env, data, unsafe.Pointer(&out[0]), C.jsize(len(out)))
	}
	return out
}

func javaBytes(env *C.JNIEnv, data []byte) C.jbyteArray {
	if len(data) == 0 {
		return C.newBytes(env, nil, 0)
	}
	return C.newBytes(env, unsafe.Pointer(&data[0]), C.jsize(len(data)))
}

//export Java_com_wails_app_WailscordHost_nativeEvent
func Java_com_wails_app_WailscordHost_nativeEvent(env *C.JNIEnv, class C.jclass, data C.jbyteArray) {
	receive(goBytes(env, data))
}

//export Java_com_wails_app_WailscordHost_nativeOpen
func Java_com_wails_app_WailscordHost_nativeOpen(env *C.JNIEnv, class C.jclass, request C.jbyteArray) C.jlong {
	return C.jlong(open(goBytes(env, request)))
}

//export Java_com_wails_app_WailscordHost_nativeHead
func Java_com_wails_app_WailscordHost_nativeHead(env *C.JNIEnv, class C.jclass, id C.jlong) C.jbyteArray {
	return javaBytes(env, head(int64(id)))
}

//export Java_com_wails_app_WailscordHost_nativeRead
func Java_com_wails_app_WailscordHost_nativeRead(env *C.JNIEnv, class C.jclass, id C.jlong, out C.jbyteArray, offset, size C.jint) C.jint {
	buf := make([]byte, min(int(size), 64<<10))
	n := read(int64(id), buf)
	if n > 0 {
		C.writeBytes(env, out, offset, unsafe.Pointer(&buf[0]), C.jsize(n))
	}
	return C.jint(n)
}

//export Java_com_wails_app_WailscordHost_nativeClose
func Java_com_wails_app_WailscordHost_nativeClose(env *C.JNIEnv, class C.jclass, id C.jlong) {
	closeExchange(int64(id))
}
