#import <AppKit/AppKit.h>

@interface WailscordTestApp : NSObject {
@public
    NSString *path;
    BOOL terminated;
}
@end

@implementation WailscordTestApp
+ (instancetype)at:(NSString *)path {
    WailscordTestApp *app = [[self new] autorelease];
    app->path = path;
    return app;
}
- (NSURL *)bundleURL { return path ? [NSURL fileURLWithPath:path isDirectory:YES] : nil; }
- (BOOL)isTerminated { return terminated; }
@end

@interface WailscordTestWorkspace : NSNotificationCenter {
@public
    WailscordTestApp *first;
    id queuedTarget;
    SEL queuedSelector;
}
@end

@implementation WailscordTestWorkspace
- (NSNotificationCenter *)notificationCenter { return self; }
- (NSArray *)runningApplications { return first ? @[first] : @[]; }
- (void)addObserver:(id)target selector:(SEL)selector name:(NSString *)name object:(id)object {
    [super addObserver:target selector:selector name:name object:object];
    if ([name isEqualToString:NSWorkspaceDidLaunchApplicationNotification]) {
        queuedTarget = [target retain];
        queuedSelector = selector;
    }
}
- (void)launch:(WailscordTestApp *)app {
    [self postNotificationName:NSWorkspaceDidLaunchApplicationNotification object:self
                      userInfo:@{NSWorkspaceApplicationKey: app}];
}
- (void)terminate:(WailscordTestApp *)app {
    app->terminated = YES;
    [self postNotificationName:NSWorkspaceDidTerminateApplicationNotification object:self
                      userInfo:@{NSWorkspaceApplicationKey: app}];
}
@end

void *newStreamWorkspace(bool running) {
    @autoreleasepool {
        WailscordTestWorkspace *workspace = [WailscordTestWorkspace new];
        if (running) workspace->first = [[WailscordTestApp at:@"/Applications/OBS.app"] retain];
        return workspace;
    }
}

void streamWorkspaceEvents(void *opaque) {
    @autoreleasepool {
        WailscordTestWorkspace *workspace = opaque;
        WailscordTestApp *first = workspace->first ?: [WailscordTestApp at:@"/Applications/OBS.app"];
        WailscordTestApp *second = [WailscordTestApp at:@"/Applications/OBS.app"];
        WailscordTestApp *labs = [WailscordTestApp at:@"/Tools/Streamlabs Desktop.app"];
        WailscordTestApp *twitch = [WailscordTestApp at:@"/Tools/Twitch Studio.app"];
        for (NSString *path in @[@"/OBS.app/Helper.app", @"/obs.app", @"/XSplit.app", @"/Bebo.app"]) {
            [workspace launch:[WailscordTestApp at:path]];
        }
        [workspace launch:first];
        [workspace launch:first];
        [workspace launch:second];
        [workspace launch:labs];
        [workspace launch:twitch];
        first->path = nil;
        [workspace terminate:first];
        [workspace terminate:first];
        [workspace terminate:second];
        [workspace launch:second];
        [workspace terminate:labs];
        [workspace terminate:twitch];
    }
}

void closeStreamWorkspace(void *opaque) {
    @autoreleasepool {
        WailscordTestWorkspace *workspace = opaque;
        NSNotification *queued = [NSNotification notificationWithName:NSWorkspaceDidLaunchApplicationNotification
            object:workspace userInfo:@{NSWorkspaceApplicationKey: [WailscordTestApp at:@"/OBS.app"]}];
        [workspace->queuedTarget performSelector:workspace->queuedSelector withObject:queued];
        [workspace->queuedTarget release];
        [workspace->first release];
        [workspace release];
    }
}
