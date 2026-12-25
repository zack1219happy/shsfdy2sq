package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"io"
	"os"
)

// A full generation checkpoint is written only when the resource plan changes.
// Each completed download commits one small record, avoiding quadratic rewriting.
type journalRecord struct {
	Generation string   `json:"generation"`
	Key        string   `json:"key"`
	Resource   resource `json:"resource"`
}

func (s *store) replayJournal() error {
	f, e := os.Open(s.path("index.journal"))
	if os.IsNotExist(e) {
		return nil
	}
	if e != nil {
		return e
	}
	defer f.Close()
	rd := bufio.NewReaderSize(f, 64<<10)
	for {
		line, err := rd.ReadSlice('\n')
		if errors.Is(err, bufio.ErrBufferFull) {
			for errors.Is(err, bufio.ErrBufferFull) {
				_, err = rd.ReadSlice('\n')
			}
			if err == io.EOF {
				return nil
			}
			if err != nil {
				return err
			}
			continue
		}
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return err
		}
		var rec journalRecord
		if json.Unmarshal(line, &rec) != nil || s.idx.Generation == "" || rec.Generation != s.idx.Generation {
			continue
		}
		r := rec.Resource
		if !assetKey.MatchString(rec.Key) || key(r.URL) != rec.Key || !validResource(r) || !validAssetMeta(r) || s.wanted[rec.Key].Kind != r.Kind {
			continue
		}
		s.idx.Entries[rec.Key] = r
	}
}
func (s *store) appendAsset(k string, r resource) error {
	b, e := json.Marshal(journalRecord{s.idx.Generation, k, r})
	if e != nil {
		return e
	}
	// Leading newline separates a torn previous record from the new one.
	b = append([]byte{'\n'}, append(b, '\n')...)
	f, e := os.OpenFile(s.path("index.journal"), os.O_WRONLY|os.O_APPEND|os.O_CREATE, 0600)
	if e != nil {
		return e
	}
	if _, e = f.Write(b); e != nil {
		f.Close()
		return e
	}
	if e = f.Sync(); e != nil {
		f.Close()
		return e
	}
	return f.Close()
}
func (s *store) persist(next index) error {
	next.Generation = secret()
	b, e := json.Marshal(next)
	if e != nil {
		return e
	}
	if e = atomicWrite(s.path("index.json"), b); e != nil {
		return e
	}
	s.idx = next
	// Old journal records cannot replay against the new generation, even if the
	// process crashes before this cleanup or the USB filesystem rejects removal.
	_ = os.Remove(s.path("index.journal"))
	return nil
}
