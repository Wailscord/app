#import <AppKit/AppKit.h>
#import "_cgo_export.h"

static bool eligible(NSRunningApplication *app) {
    return app.activationPolicy == NSApplicationActivationPolicyRegular &&
           !app.terminated && app.bundleIdentifier.length && app.localizedName.length &&
           ![app.bundleIdentifier isEqualToString:NSRunningApplication.currentApplication.bundleIdentifier];
}

bool wailscordRunningApps(uintptr_t handle) {
    @autoreleasepool {
        NSArray<NSRunningApplication *> *apps = NSWorkspace.sharedWorkspace.runningApplications;
        if (!apps) return false;
        for (NSRunningApplication *app in apps) {
            if (!eligible(app)) continue;
            const char *identifier = app.bundleIdentifier.UTF8String;
            const char *name = app.localizedName.UTF8String;
            if (identifier && name) {
                wailscordAppendCandidate(handle, (char *)identifier, (char *)name);
            }
        }
        return true;
    }
}

static NSString *bundleIdentifier(const char *identifier, size_t length) {
    return [[[NSString alloc] initWithBytes:identifier length:length encoding:NSUTF8StringEncoding] autorelease];
}

static NSRunningApplication *registeredApp(NSString *bundleID) {
    NSRunningApplication *match = nil;
    for (NSRunningApplication *app in [NSRunningApplication runningApplicationsWithBundleIdentifier:bundleID]) {
        if (!eligible(app)) continue;
        if (app.active) return app;
        if (!match) match = app;
    }
    return match;
}

WailscordAppState wailscordRunningApp(const char *identifier, size_t length) {
    @autoreleasepool {
        NSString *bundleID = bundleIdentifier(identifier, length);
        NSRunningApplication *match = bundleID ? registeredApp(bundleID) : nil;
        if (!match) return (WailscordAppState){0};
        int64_t started = match.launchDate.timeIntervalSince1970 * 1000;
        return (WailscordAppState){.started = started > 0 ? started : 1, .active = match.active};
    }
}

char *wailscordLocateApp(const char *identifier, size_t length, bool *running) {
    @autoreleasepool {
        NSString *bundleID = bundleIdentifier(identifier, length);
        if (!bundleID) return NULL;
        NSRunningApplication *app = registeredApp(bundleID);
        *running = app != nil;
        NSURL *location = app ? app.bundleURL : [NSWorkspace.sharedWorkspace URLForApplicationWithBundleIdentifier:bundleID];
        const char *path = location.path.UTF8String;
        return path ? strdup(path) : NULL;
    }
}
