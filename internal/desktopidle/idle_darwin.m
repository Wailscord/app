#import <AppKit/AppKit.h>
#import <CoreGraphics/CoreGraphics.h>
#import "_cgo_export.h"

double wailscordIdleSeconds(void) {
    return CGEventSourceSecondsSinceLastEventType(kCGEventSourceStateHIDSystemState,
                                                  kCGAnyInputEventType);
}

static NSString *const screenLocked = @"com.apple.screenIsLocked";
static NSString *const screenUnlocked = @"com.apple.screenIsUnlocked";

@interface WailscordIdleObserver : NSObject {
    bool locked;
    bool suspended;
@public
    uintptr_t handle;
}
@end

@implementation WailscordIdleObserver
- (void)update:(bool *)flag to:(bool)value {
    @synchronized (self) {
        if (!handle || *flag == value) return;
        *flag = value;
        wailscordIdleChanged(handle, locked, suspended);
    }
}

- (void)screenChanged:(NSNotification *)note {
    [self update:&locked to:[note.name isEqualToString:screenLocked]];
}

- (void)powerChanged:(NSNotification *)note {
    [self update:&suspended to:[note.name isEqualToString:NSWorkspaceWillSleepNotification]];
}
@end

void *wailscordObserveIdle(uintptr_t handle) {
    @autoreleasepool {
        WailscordIdleObserver *observer = [WailscordIdleObserver new];
        observer->handle = handle;
        NSDistributedNotificationCenter *screen = NSDistributedNotificationCenter.defaultCenter;
        for (NSString *name in @[screenLocked, screenUnlocked]) {
            [screen addObserver:observer selector:@selector(screenChanged:) name:name object:nil
             suspensionBehavior:NSNotificationSuspensionBehaviorDeliverImmediately];
        }
        NSNotificationCenter *power = NSWorkspace.sharedWorkspace.notificationCenter;
        for (NSString *name in @[NSWorkspaceWillSleepNotification, NSWorkspaceDidWakeNotification]) {
            [power addObserver:observer selector:@selector(powerChanged:) name:name object:nil];
        }
        return observer;
    }
}

void wailscordStopObservingIdle(void *opaque) {
    @autoreleasepool {
        WailscordIdleObserver *observer = opaque;
        @synchronized (observer) {
            observer->handle = 0;
        }
        [NSDistributedNotificationCenter.defaultCenter removeObserver:observer];
        [NSWorkspace.sharedWorkspace.notificationCenter removeObserver:observer];
        [observer release];
    }
}
