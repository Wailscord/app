#import <AppKit/AppKit.h>
#import "_cgo_export.h"

bool wailscordCheckSpelling(const char *bytes, size_t length, uintptr_t handle) {
    @autoreleasepool {
        NSString *word = [[[NSString alloc] initWithBytes:bytes
                                                   length:length
                                                 encoding:NSUTF8StringEncoding] autorelease];
        NSSpellChecker *checker = NSSpellChecker.sharedSpellChecker;
        NSRange error = [checker checkSpellingOfString:word startingAt:0 language:nil
                                                  wrap:NO inSpellDocumentWithTag:0 wordCount:NULL];
        if (!NSEqualRanges(error, NSMakeRange(0, word.length))) return false;

        NSArray<NSString *> *guesses = [checker guessesForWordRange:error inString:word
                                                           language:nil inSpellDocumentWithTag:0];
        NSUInteger count = MIN(guesses.count, 5);
        for (NSUInteger i = 0; i < count; i++) {
            wailscordAppendSpellingGuess(handle, (char *)guesses[i].UTF8String);
        }
        return true;
    }
}

const char *wailscordPasteboardKind(NSPasteboard *board) {
    if (![board canReadItemWithDataConformingToTypes:@[@"public.image"]]) return "";
    if (![board.types containsObject:NSPasteboardTypeString]) return "image";

    NSString *text = [board stringForType:NSPasteboardTypeString];
    NSCharacterSet *nonblank = NSCharacterSet.whitespaceAndNewlineCharacterSet.invertedSet;
    return text.length && [text rangeOfCharacterFromSet:nonblank].location != NSNotFound ? "mixed" : "image";
}

const char *wailscordEditorClipboardKind(void) {
    @autoreleasepool {
        return wailscordPasteboardKind(NSPasteboard.generalPasteboard);
    }
}

bool wailscordCopyFile(const char *path) {
    @autoreleasepool {
        NSURL *url = [NSURL fileURLWithPath:@(path) isDirectory:NO];
        NSPasteboard *board = NSPasteboard.generalPasteboard;
        [board clearContents];
        return [board writeObjects:@[ url ]];
    }
}
