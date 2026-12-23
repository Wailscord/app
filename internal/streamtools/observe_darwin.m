#import <AppKit/AppKit.h>
#import "_cgo_export.h"

@interface WailscordStreamObserver : NSObject {
    NSNotificationCenter *center;
    NSMutableSet<NSRunningApplication *> *instances;
    uintptr_t handle;
}
@end

@implementation WailscordStreamObserver
- (void)addApplication:(NSRunningApplication *)app {
    NSString *name = app.bundleURL.lastPathComponent;
    if (([name isEqualToString:@"OBS.app"] || [name isEqualToString:@"Streamlabs Desktop.app"] ||
         [name isEqualToString:@"Twitch Studio.app"]) && !app.terminated) {
        [instances addObject:app];
    }
}

- (void)applicationChanged:(NSNotification *)note {
    @synchronized (self) {
        if (!handle) return;
        NSRunningApplication *app = note.userInfo[NSWorkspaceApplicationKey];
        NSUInteger previous = instances.count;
        if ([note.name isEqualToString:NSWorkspaceDidLaunchApplicationNotification]) {
            [self addApplication:app];
        } else {
            [instances removeObject:app];
        }
        if (instances.count != previous) wailscordStreamToolsChanged(handle, instances.count);
    }
}

- (void)observe:(NSWorkspace *)workspace handle:(uintptr_t)h {
    center = [workspace.notificationCenter retain];
    instances = [NSMutableSet new];
    @synchronized (self) {
        for (NSString *name in @[NSWorkspaceDidLaunchApplicationNotification,
                                 NSWorkspaceDidTerminateApplicationNotification]) {
            [center addObserver:self selector:@selector(applicationChanged:) name:name object:nil];
        }
        for (NSRunningApplication *app in workspace.runningApplications) [self addApplication:app];
        handle = h;
        wailscordStreamToolsChanged(handle, instances.count);
    }
}

- (void)stop {
    @synchronized (self) {
        handle = 0;
    }
    [center removeObserver:self];
}

- (void)dealloc {
    [instances release];
    [center release];
    [super dealloc];
}
@end

void *wailscordObserveStreamTools(uintptr_t handle, void *workspace) {
    @autoreleasepool {
        WailscordStreamObserver *observer = [WailscordStreamObserver new];
        [observer observe:workspace ?: NSWorkspace.sharedWorkspace handle:handle];
        return observer;
    }
}

void wailscordStopObservingStreamTools(void *opaque) {
    @autoreleasepool {
        WailscordStreamObserver *observer = opaque;
        [observer stop];
        [observer release];
    }
}
