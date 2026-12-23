package etf

import "errors"

const (
	tagVersion       = 131
	tagNewFloat      = 70
	tagBitBinary     = 77
	tagSmallInteger  = 97
	tagInteger       = 98
	tagAtom          = 100
	tagSmallTuple    = 104
	tagLargeTuple    = 105
	tagNil           = 106
	tagString        = 107
	tagList          = 108
	tagBinary        = 109
	tagSmallBig      = 110
	tagLargeBig      = 111
	tagSmallAtom     = 115
	tagMap           = 116
	tagAtomUTF8      = 118
	tagSmallAtomUTF8 = 119
)

const maxDepth = 4096

const maxSafeInteger = 1<<53 - 1

var (
	ErrTooDeep   = errors.New("etf: nesting too deep")
	ErrTruncated = errors.New("etf: unexpected end of data")
)
