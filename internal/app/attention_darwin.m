#import <AppKit/AppKit.h>

long wailscordRequestCallAttention(void) {
    if (NSApp.isActive) return 0;
    return [NSApp requestUserAttention:NSCriticalRequest];
}

void wailscordCancelCallAttention(long request) {
    [NSApp cancelUserAttentionRequest:request];
}
