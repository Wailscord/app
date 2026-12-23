//go:build android && cgo

package androidhost

/*
#include <jni.h>
#include <pthread.h>

static JavaVM *networkVM;
static jclass networkClass;
static jmethodID networkRead;
static jmethodID networkSend;
static pthread_key_t networkThread;

static void networkDetach(void *env) { (*networkVM)->DetachCurrentThread(networkVM); }

static int networkAttach(JNIEnv *env, jclass cls) {
	if ((*env)->GetJavaVM(env, &networkVM) != 0 || pthread_key_create(&networkThread, networkDetach) != 0) return 0;
	networkClass = (*env)->NewGlobalRef(env, cls);
	networkRead = (*env)->GetStaticMethodID(env, cls, "read", "(JLjava/nio/ByteBuffer;)I");
	networkSend = (*env)->GetStaticMethodID(env, cls, "send", "(JLjava/nio/ByteBuffer;Z)Z");
	return networkClass != NULL && networkRead != NULL && networkSend != NULL;
}

static JNIEnv *networkEnv(void) {
	JNIEnv *env = NULL;
	if ((*networkVM)->GetEnv(networkVM, (void **)&env, JNI_VERSION_1_6) == JNI_OK) return env;
	if ((*networkVM)->AttachCurrentThread(networkVM, &env, NULL) != 0) return NULL;
	pthread_setspecific(networkThread, env);
	return env;
}

static int networkFinish(JNIEnv *env, jobject buffer) {
	int failed = (*env)->ExceptionCheck(env);
	if (failed) {
		(*env)->ExceptionDescribe(env);
		(*env)->ExceptionClear(env);
	}
	(*env)->DeleteLocalRef(env, buffer);
	return failed;
}

static jint networkReadInto(jlong id, void *out, jlong size, jint failed) {
	JNIEnv *env = networkEnv();
	if (env == NULL) return failed;
	jobject buffer = (*env)->NewDirectByteBuffer(env, out, size);
	jint count = buffer == NULL ? failed : (*env)->CallStaticIntMethod(env, networkClass, networkRead, id, buffer);
	return networkFinish(env, buffer) ? failed : count;
}

static jboolean networkSendFrom(jlong id, void *data, jlong size, jboolean binary) {
	JNIEnv *env = networkEnv();
	if (env == NULL) return JNI_FALSE;
	jobject buffer = (*env)->NewDirectByteBuffer(env, data, size);
	jboolean sent = buffer == NULL ? JNI_FALSE : (*env)->CallStaticBooleanMethod(env, networkClass, networkSend, id, buffer, binary);
	return networkFinish(env, buffer) ? JNI_FALSE : sent;
}

static void *networkBuffer(JNIEnv *env, jobject buffer) { return (*env)->GetDirectBufferAddress(env, buffer); }

static jlong networkBufferSize(JNIEnv *env, jobject buffer) { return (*env)->GetDirectBufferCapacity(env, buffer); }
*/
import "C"

import "unsafe"

//export Java_com_wails_app_Network_nativeAttach
func Java_com_wails_app_Network_nativeAttach(env *C.JNIEnv, class C.jclass) C.jboolean {
	return C.jboolean(C.networkAttach(env, class))
}

func readNetwork(id int64, p []byte) int {
	return int(C.networkReadInto(C.jlong(id), unsafe.Pointer(unsafe.SliceData(p)), C.jlong(len(p)), networkFailed))
}

func sendNetwork(id int64, data []byte, binary bool) bool {
	var flag C.jboolean
	if binary {
		flag = 1
	}
	return C.networkSendFrom(C.jlong(id), unsafe.Pointer(unsafe.SliceData(data)), C.jlong(len(data)), flag) != 0
}

//export Java_com_wails_app_Network_nativeEvent
func Java_com_wails_app_Network_nativeEvent(env *C.JNIEnv, class C.jclass, id C.jlong, event C.jbyteArray) {
	DefaultNetwork.Event(int64(id), goBytes(env, event))
}

//export Java_com_wails_app_Network_nativeMessage
func Java_com_wails_app_Network_nativeMessage(env *C.JNIEnv, class C.jclass, id C.jlong, data C.jbyteArray, binary C.jboolean) {
	DefaultNetwork.Message(int64(id), goBytes(env, data), binary != 0)
}

//export Java_com_wails_app_Network_nativeUpload
func Java_com_wails_app_Network_nativeUpload(env *C.JNIEnv, class C.jclass, id C.jlong, out C.jobject, restart C.jboolean) C.jint {
	p := unsafe.Slice((*byte)(C.networkBuffer(env, out)), int(C.networkBufferSize(env, out)))
	return C.jint(DefaultNetwork.Upload(int64(id), p, restart != 0))
}
