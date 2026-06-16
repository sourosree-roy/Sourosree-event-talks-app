import os
import re
import datetime
import xml.etree.ElementTree as ET
import urllib.request
from flask import Flask, jsonify, render_template, send_from_directory
from bs4 import BeautifulSoup

app = Flask(__name__, static_folder='static', template_folder='templates')

FEED_URL = "https://docs.cloud.google.com/feeds/bigquery-release-notes.xml"
CACHE_DURATION = datetime.timedelta(minutes=5)

# Caching variables
_cache_data = None
_last_fetch_time = None

def clean_html_content(html):
    """
    Cleans up common artifacts from Google feed content.
    """
    if not html:
        return ""
    # Ensure links open in a new tab and look professional
    soup = BeautifulSoup(html, 'html.parser')
    for a in soup.find_all('a'):
        a['target'] = '_blank'
        a['rel'] = 'noopener noreferrer'
    return str(soup)

def extract_plain_text(html):
    """
    Extracts text from HTML to make front-end search robust (avoiding matching tags).
    """
    if not html:
        return ""
    soup = BeautifulSoup(html, 'html.parser')
    return soup.get_text().strip()

def parse_xml_feed(xml_content):
    """
    Parses the BigQuery release notes Atom feed.
    """
    # Atom namespace
    ns = {'atom': 'http://www.w3.org/2005/Atom'}
    
    try:
        root = ET.fromstring(xml_content)
    except ET.ParseError as e:
        print(f"XML Parse Error: {e}")
        return None

    entries_list = []
    all_items = []
    
    # Track statistics
    types_count = {}
    monthly_count = {}
    
    for entry_node in root.findall('atom:entry', ns):
        title = entry_node.find('atom:title', ns)
        title_text = title.text if title is not None else ""
        
        updated = entry_node.find('atom:updated', ns)
        updated_text = updated.text if updated is not None else ""
        
        link = entry_node.find('atom:link[@rel="alternate"]', ns)
        link_href = link.attrib.get('href', '') if link is not None else ""
        
        content = entry_node.find('atom:content', ns)
        content_html = content.text if content is not None else ""
        
        # Parse update date (e.g. "2026-06-15T00:00:00-07:00" -> "2026-06-15")
        date_iso = updated_text[:10] if len(updated_text) >= 10 else ""
        
        # Parse month for statistics (e.g. "2026-06")
        month_str = updated_text[:7] if len(updated_text) >= 7 else ""
        
        # Split entry content into individual release note items by <h3> tag
        items = []
        if content_html:
            parts = re.split(r'(<h3>.*?</h3>)', content_html)
            
            if len(parts) <= 1:
                # No h3 tags, treat entire content as a general release note
                cleaned_html = clean_html_content(content_html)
                plain_text = extract_plain_text(cleaned_html)
                item = {
                    'type': 'General',
                    'content': cleaned_html,
                    'plain_text': plain_text
                }
                items.append(item)
            else:
                # If there is text before the first h3, treat it as general
                if parts[0].strip():
                    cleaned_html = clean_html_content(parts[0])
                    plain_text = extract_plain_text(cleaned_html)
                    items.append({
                        'type': 'General',
                        'content': cleaned_html,
                        'plain_text': plain_text
                    })
                
                # Iterate through pairs of (<h3>Type</h3>, content)
                for i in range(1, len(parts), 2):
                    h3_part = parts[i]
                    content_part = parts[i+1] if i+1 < len(parts) else ""
                    
                    # Extract the type name (e.g., "Feature", "Change", "Issue", "Deprecation")
                    type_match = re.search(r'<h3>(.*?)</h3>', h3_part)
                    item_type = type_match.group(1).strip() if type_match else "General"
                    
                    cleaned_html = clean_html_content(content_part)
                    plain_text = extract_plain_text(cleaned_html)
                    
                    items.append({
                        'type': item_type,
                        'content': cleaned_html,
                        'plain_text': plain_text
                    })
        
        # Assemble processed entry
        processed_entry = {
            'date_str': title_text,
            'date_iso': date_iso,
            'link': link_href,
            'items': items
        }
        entries_list.append(processed_entry)
        
        # Compile items and update stats
        for item in items:
            t = item['type']
            types_count[t] = types_count.get(t, 0) + 1
            
            # Track monthly distribution
            if month_str:
                monthly_count[month_str] = monthly_count.get(month_str, 0) + 1
                
            all_items.append({
                'date_str': title_text,
                'date_iso': date_iso,
                'link': link_href,
                'type': t,
                'content': item['content'],
                'plain_text': item['plain_text']
            })

    # Sort monthly counts chronologically
    sorted_monthly = dict(sorted(monthly_count.items()))

    return {
        'entries': entries_list,
        'items': all_items,
        'stats': {
            'total_entries': len(entries_list),
            'total_items': len(all_items),
            'types_distribution': types_count,
            'monthly_distribution': sorted_monthly
        }
    }

def get_data(force_refresh=False):
    global _cache_data, _last_fetch_time
    
    now = datetime.datetime.now()
    
    if force_refresh or _cache_data is None or _last_fetch_time is None or (now - _last_fetch_time) > CACHE_DURATION:
        try:
            print("Fetching fresh feed from BigQuery...")
            # Use urllib.request with a custom User-Agent to avoid blocking
            req = urllib.request.Request(
                FEED_URL, 
                headers={'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'}
            )
            with urllib.request.urlopen(req) as response:
                xml_content = response.read()
                
            parsed_data = parse_xml_feed(xml_content)
            if parsed_data:
                _cache_data = parsed_data
                _last_fetch_time = now
                print("Cache updated successfully.")
        except Exception as e:
            print(f"Error fetching/parsing feed: {e}")
            # If fetch fails but cache exists, fall back to cache
            if _cache_data is not None:
                print("Falling back to cached data.")
            else:
                return None, f"Failed to fetch feed: {str(e)}"
                
    return _cache_data, None

# --- Routes ---

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/release-notes')
def get_release_notes():
    data, error = get_data()
    if error:
        return jsonify({'error': error}), 500
        
    response_data = data.copy()
    response_data['last_sync'] = _last_fetch_time.isoformat() if _last_fetch_time else None
    response_data['cached'] = True
    return jsonify(response_data)

@app.route('/api/release-notes/refresh')
def refresh_release_notes():
    data, error = get_data(force_refresh=True)
    if error:
        return jsonify({'error': error}), 500
        
    response_data = data.copy()
    response_data['last_sync'] = _last_fetch_time.isoformat() if _last_fetch_time else None
    response_data['cached'] = False
    return jsonify(response_data)

if __name__ == '__main__':
    # Listen on all interfaces so it's accessible
    app.run(host='127.0.0.1', port=5000, debug=True)
